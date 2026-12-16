import {validDesign} from './card-design.mjs';
import {createHash,randomBytes,randomUUID,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readLibrary,writeLibrary} from './trainer-library.mjs';
import {TrainerError} from './trainer-errors.mjs';
import {createTrainerSessions} from './trainer-sessions.mjs';

const scrypt=promisify(scryptCallback);
const SCRYPT={N:32768,r:8,p:1,keylen:64,maxmem:64*1024*1024};
const DUMMY_SALT=Buffer.alloc(16,0x6d);
const DUMMY_HASH=Buffer.alloc(SCRYPT.keylen);
const SESSION_MS=7*24*60*60*1000;
const LOGIN_FAILURE_LIMIT=5,LOGIN_WINDOW_MS=15*60*1000,LOGIN_LOCK_MS=15*60*1000;
const hash=value=>createHash('sha256').update(value).digest('hex');
const error=(statusCode,message)=>new TrainerError(statusCode,message);
const validUsername=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{3,24}$/.test(value);

async function passwordHash(password,salt) {
  return scrypt(password,salt,SCRYPT.keylen,{N:SCRYPT.N,r:SCRYPT.r,p:SCRYPT.p,maxmem:SCRYPT.maxmem});
}

function validateNewPassword(password) {
  if(typeof password!=='string'||Buffer.byteLength(password)<12||Buffer.byteLength(password)>128) {
    throw error(400,'La contraseña debe tener entre 12 y 128 bytes.');
  }
}

export function createTrainerAccounts({
  store,
  now=Date.now,
  sessionMs=SESSION_MS,
  accessMs,browserSessionMs,
  anonymizeRanked,removeSocial,removeTournaments,
  registrationEnabled=process.env.TRAINER_ALLOW_REGISTRATION==='true'&&process.env.TRAINER_SECURITY_REVIEWED==='true'
}={}) {
  if(!store) throw new TypeError('Se requiere una capa de persistencia.');
  const sessions=createTrainerSessions({store,now,sessionMs,accessMs,browserSessionMs});
  const readSession=sessions.authenticate;

  async function findAccount(username) {
    const name=username.toLowerCase(),claimHash=hash(name);
    const claim=await store.get('claim','username:'+claimHash);
    return claim?store.get('account',claim.userId):null;
  }

  const concurrent=cause=>[404,409,412].includes(Number(cause.statusCode??cause.code));

  // Contador durable por nombre: sobrevive al reinicio porque vive en el mismo almacén que las cuentas.
  async function lockUntil(key) {
    const saved=await store.get('login-attempt',key);
    return saved?.blockedUntil>now()?saved.blockedUntil:0;
  }

  async function recordFailure(key) {
    for(let attempt=0;attempt<5;attempt++) {
      const time=now(),saved=await store.get('login-attempt',key);
      const doc=saved?{...saved}:{id:'login-attempt',pk:key,type:'login-throttle'};
      if(!saved||time-saved.windowStart>=LOGIN_WINDOW_MS) {
        doc.failures=0;doc.windowStart=time;doc.blockedUntil=0;doc.createdAt=time;
      }
      doc.failures+=1;
      if(doc.failures>=LOGIN_FAILURE_LIMIT) doc.blockedUntil=time+LOGIN_LOCK_MS;
      doc.ttl=Math.max(1,Math.ceil((Math.max(doc.windowStart+LOGIN_WINDOW_MS,doc.blockedUntil)-time)/1000));
      try {
        return saved?await store.replace(doc,{accessCondition:{type:'IfMatch',condition:saved._etag}})
          :await store.create(doc);
      } catch(cause) {
        if(!concurrent(cause)) throw cause;
      }
    }
    throw error(409,'El inicio de sesión cambió. Vuelve a intentarlo.');
  }

  async function clearFailures(key) {
    const saved=await store.get('login-attempt',key);
    if(!saved) return;
    try {
      await store.delete('login-attempt',key,saved._etag?{accessCondition:{type:'IfMatch',condition:saved._etag}}:undefined);
    } catch(cause) {
      if(!concurrent(cause)) throw cause;
    }
  }

  async function current(token) {
    const identity=await readSession(token);
    if(!identity) throw error(401,'La sesión no es válida o ha caducado.');
    const [profile,stats]=await Promise.all([
      store.get('profile',identity.account.userId),
      store.get('stats',identity.account.userId)
    ]);
    return {...identity,profile,stats};
  }

  return {
    available:store.enabled,
    battleIdentity:sessions.battleIdentity,
    sessionChallenge:sessions.challenge,
    renewSession:sessions.renew,
    revokeSession:sessions.revoke,
    logout:sessions.logout,
    registrationEnabled:!!(store.enabled&&registrationEnabled),
    async register(username,password,browserKey) {
      if(!store.enabled) throw error(503,'Las cuentas no están configuradas.');
      if(!registrationEnabled) throw error(403,'El registro público está desactivado.');
      if(!validUsername(username)) throw error(400,'El usuario debe tener entre 3 y 24 letras, números, guiones o guiones bajos.');
      sessions.checkKey(browserKey);
      validateNewPassword(password);
      await store.ready();
      const name=username.toLowerCase(),userId=randomUUID(),claimHash=hash(name);
      const salt=randomBytes(16),digest=await passwordHash(password,salt);
      const claim={id:'claim',pk:'username:'+claimHash,type:'username',username:name,userId};
      let savedClaim;
      try {
        savedClaim=await store.create(claim);
      } catch(cause) {
        if(cause.statusCode===409||cause.code===409) throw error(409,'No se pudo completar el registro.');
        throw cause;
      }
      const createdAt=now();
      const account={
        id:'account',pk:userId,type:'account',userId,username:name,status:'active',
        passwordSalt:salt.toString('hex'),passwordHash:digest.toString('hex'),
        passwordAlgorithm:'scrypt',credentialVersion:0,createdAt
      };
      const profile={
        id:'profile',pk:userId,type:'profile',userId,displayName:name,avatarPokemon:25,
        favorites:[],publicRanking:false,createdAt
      };
      const stats={
        id:'stats',pk:userId,type:'stats',userId,matches:0,wins:0,losses:0,
        experience:0,level:1,rating:1000,rankedMatches:0,createdAt
      };
      try {
        await store.batch(userId,[account,profile,stats].map(resourceBody=>({operationType:'Create',resourceBody})));
      } catch(cause) {
        // A timeout can hide a committed batch. Keep the claim if its outcome is unknown.
        if(!await store.get('account',userId)){
          const status=Number(cause.statusCode??cause.code??cause.cause?.code);
          if([400,401,403,404,409,413,429].includes(status)){
            await store.delete('claim',claim.pk,{accessCondition:{type:'IfMatch',condition:savedClaim._etag}});
          }
          throw cause;
        }
      }
      const session=await sessions.issue(account,browserKey);
      return {session,account,profile,stats};
    },
    async login(username,password,browserKey) {
      if(!store.enabled) throw error(503,'Las cuentas no están configuradas.');
      sessions.checkKey(browserKey);
      await store.ready();
      const throttleKey=typeof username==='string'&&username?'login:'+hash(username.toLowerCase()):null;
      if(throttleKey) {
        const until=await lockUntil(throttleKey);
        if(until) {
          const minutes=Math.max(1,Math.ceil((until-now())/60000));
          throw error(429,`Demasiados intentos fallidos. Vuelve a intentarlo en ${minutes} ${minutes===1?'minuto':'minutos'}.`);
        }
      }
      const valid=validUsername(username)&&typeof password==='string'&&Buffer.byteLength(password)<=128;
      const account=valid?await findAccount(username):null;
      const candidate=typeof password==='string'&&Buffer.byteLength(password)<=128?password:'\0';
      const salt=account?Buffer.from(account.passwordSalt,'hex'):DUMMY_SALT;
      const expected=account?Buffer.from(account.passwordHash,'hex'):DUMMY_HASH;
      const actual=await passwordHash(candidate,salt);
      const matches=expected.length===actual.length&&timingSafeEqual(actual,expected);
      if(!valid||!account||account.status!=='active'||!matches) {
        if(throttleKey) await recordFailure(throttleKey);
        throw error(401,'Usuario o contraseña incorrectos.');
      }
      if(throttleKey) await clearFailures(throttleKey);
      const session=await sessions.issue(account,browserKey);
      return {session,account,profile:await store.get('profile',account.userId),stats:await store.get('stats',account.userId)};
    },
    async authenticate(token) {
      if(!store.enabled) throw error(503,'Las cuentas no están configuradas.');
      return current(token);
    },
    async library(token,changes) {
      const identity=await readSession(token);
      if(!identity) throw error(401,'La sesión no es válida o ha caducado.');
      const {account}=identity;
      if(changes) return writeLibrary(store,account,changes);
      const profile=account.library?null:await store.get('profile',account.userId);
      return readLibrary(account,profile);
    },
    async saveCard(token,{displayName,avatarPokemon,cardTheme,region,design,version=0}) {
      const identity=await readSession(token);
      if(!identity) throw error(401,'La sesión no es válida o ha caducado.');
      const name=typeof displayName==='string' ? displayName.trim() : '';
      if(!/^[\p{L}\p{M}\p{N} _-]{1,24}$/u.test(name) ||
         !Number.isInteger(avatarPokemon)||avatarPokemon<1||avatarPokemon>1025||
         !['mar','coral','noche'].includes(cardTheme)) throw error(400,'Revisa el nombre, el Pokémon y el color de la tarjeta.');
      if(region!==undefined&&!['Kanto','Johto','Hoenn','Sinnoh','Teselia','Kalos','Alola','Galar','Paldea'].includes(region))throw error(400,'Diseño regional desconocido.');
      const profile=await store.get('profile',identity.account.userId);
      if(version!==(profile?.cardVersion??0)) throw error(409,'La tarjeta cambió. Vuelve a iniciar sesión para cargarla.');
      const fields={displayName:name,avatarPokemon,cardTheme};
      if(region!==undefined)fields.region=region;
      if(design!==undefined){
        if(!validDesign(design,avatarPokemon))throw error(400,'Diseño de tarjeta desconocido.');
        fields.design=design;fields.cardUpdatedAt=now();
      }else if(profile?.design){fields.design={...profile.design,form:profile.avatarPokemon===avatarPokemon?profile.design.form:0};}
      try {
        if(profile){
          await store.replace({...profile,...fields,cardVersion:version+1},
            {accessCondition:{type:'IfMatch',condition:profile._etag}});
        } else {
          // A legacy profile can be missing. Tie its creation to the still-active account.
          const account=identity.account;
          await store.batch(account.userId,[
            {operationType:'Replace',id:account.id,ifMatch:account._etag,resourceBody:account},
            {operationType:'Create',resourceBody:{id:'profile',pk:account.userId,userId:account.userId,type:'profile',...fields,cardVersion:1}}
          ]);
        }
      } catch(cause){
        if([404,409,412].includes(Number(cause.statusCode??cause.code??cause.cause?.code)))throw error(409,'La tarjeta cambió. Vuelve a iniciar sesión para cargarla.');
        throw cause;
      }
      return {...fields,version:version+1};
    },
    async changePassword(token,currentPassword,newPassword) {
      if(!store.enabled) throw error(503,'Las cuentas no están configuradas.');
      validateNewPassword(newPassword);
      const identity=await current(token),account=identity.account;
      const actual=await passwordHash(typeof currentPassword==='string'&&Buffer.byteLength(currentPassword)<=128?currentPassword:'\0',Buffer.from(account.passwordSalt,'hex'));
      const expected=Buffer.from(account.passwordHash,'hex');
      if(actual.length!==expected.length||!timingSafeEqual(actual,expected)) {
        throw error(401,'La contraseña actual no es correcta.');
      }
      const salt=randomBytes(16),digest=await passwordHash(newPassword,salt);
      account.passwordSalt=salt.toString('hex');
      account.passwordHash=digest.toString('hex');
      account.passwordUpdatedAt=now();
      account.credentialVersion++;
      try {await store.replace(account,account._etag?{accessCondition:{type:'IfMatch',condition:account._etag}}:undefined)}
      catch(cause){if(Number(cause.statusCode??cause.code)===412)throw error(409,'La cuenta cambió. Vuelve a intentarlo.');throw cause}
      const session=await sessions.issue(account,identity.session.publicKey);
      return {session,account,profile:identity.profile,stats:identity.stats};
    },
    async deleteAccount(token) {
      if(!store.enabled) throw error(503,'Las cuentas no están configuradas.');
      const session=await sessions.record(token,true);
      if(!session||session.expiresAt<=now()) throw error(401,'La sesión no es válida o ha caducado.');
      const digest=session.id;
      const accessHash=session.publicKey?hash(token):undefined;
      const account=await store.get('account',session.userId);
      if(account&&account.status==='active') {
        if(account.credentialVersion!==session.version||accessHash&&!session.access.some(item=>item.digest===accessHash&&item.expiresAt>now())) {
          throw error(401,'La sesión no es válida o ha caducado.');
        }
        account.status='deleting';
        account.deletionSession=digest;
        if(accessHash)account.deletionAccess=accessHash;
        try {await store.replace(account,account._etag?{accessCondition:{type:'IfMatch',condition:account._etag}}:undefined)}
        catch(cause){if(Number(cause.statusCode??cause.code)===412)throw error(409,'La cuenta cambió. Vuelve a intentarlo.');throw cause}
      } else if(account?.deletionSession&&(account.deletionSession!==digest||account.deletionAccess!==accessHash)) {
        throw error(401,'La sesión no es válida o ha caducado.');
      }
      await removeSocial?.(session.userId);
      await anonymizeRanked?.(session.userId);
      const otherSessions=await store.query({
        query:'SELECT c.id, c.pk FROM c WHERE c.type = @type AND c.userId = @userId',
        parameters:[{name:'@type',value:'session'},{name:'@userId',value:session.userId}]
      });
      for(const saved of otherSessions) if(saved.id!==digest) await store.delete(saved.id,saved.pk);
      const records=await store.query({
        query:'SELECT c.id, c.pk FROM c WHERE c.pk = @pk',
        parameters:[{name:'@pk',value:session.userId}]
      },session.userId);
      await removeTournaments?.(session.userId,records);
      const accountDocs=records.filter(record=>record.id!=='account');
      for(let offset=0;offset<accountDocs.length;offset+=100) {
        await store.batch(session.userId,accountDocs.slice(offset,offset+100).map(record=>({operationType:'Delete',id:record.id})));
      }
      if(account) await store.delete('account',session.userId);
      const claim=await store.get('claim',session.claimPk);
      if(claim?.userId===session.userId){
        await store.delete('claim',session.claimPk,claim._etag?{accessCondition:{type:'IfMatch',condition:claim._etag}}:undefined);
      }
      const remaining=await store.query({
        query:'SELECT c.id, c.pk FROM c WHERE c.type = @type AND c.userId = @userId',
        parameters:[{name:'@type',value:'session'},{name:'@userId',value:session.userId}]
      });
      for(const saved of remaining) if(saved.id!==digest) await store.delete(saved.id,saved.pk);
      await store.delete(digest,session.pk);
      return true;
    },
    async isUsernameReserved(username) {
      if(!store.enabled||!validUsername(username)) return false;
      return !!await store.get('claim','username:'+hash(username.toLowerCase()));
    }
  };
}
