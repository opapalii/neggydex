import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {LIBRARY_LIMIT,readLibrary} from './trainer-library.mjs';
import {TrainerError} from './trainer-errors.mjs';
import {validBearer} from './trainer-sessions.mjs';
import {createFailureCounter} from './login-limits.mjs';

const BODY_LIMIT=16*1024;
const WINDOW_MS=15*60*1000;
const MAX_ATTEMPTS=10;
const MAX_PASSWORD_JOBS=3,MAX_PASSWORD_JOBS_PER_ADDRESS=2;
const TOURNAMENTS_PATH='/api/trainer/tournaments';
const TOURNAMENT_PATH=/^\/api\/trainer\/tournaments\/([a-f0-9]{32})(?:\/(register|confirm|unconfirm|withdraw|close|cancel|reschedule|sheets\/[1-4]:[1-8]))?$/;
const TOURNAMENT_ARENA_PATH=/^\/api\/trainer\/tournaments\/([a-f0-9]{32})\/arena\/([1-4]:[1-8])(?:\/(check-in|ticket))?$/;
const json=(res,status,body)=>{
  res.writeHead(status,{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff'
  });
  res.end(JSON.stringify(body));
};

async function readJson(req,limit=BODY_LIMIT) {
  if(Number(req.headers['content-length'])>limit)throw new TrainerError(413,'La solicitud supera el tamaño permitido.');
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) {
    throw new TrainerError(415,'Se esperaba contenido JSON.');
  }
  const chunks=[];
  let length=0;
  for await(const chunk of req) {
    length+=chunk.length;
    if(length>limit) throw new TrainerError(413,'La solicitud supera el tamaño permitido.');
    chunks.push(chunk);
  }
  try {
    const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new TrainerError(400,'El JSON de la solicitud no es válido.');
  }
}

function bearer(req) {
  const value=req.headers.authorization;
  const token=typeof value==='string'&&value.startsWith('Bearer ')?value.slice(7):null;
  return validBearer(token)?token:null;
}

function rateAddress(req,trustAzureClientIp) {
  if(!req)return 'global';
  // App Service overwrites Client-IP at its frontend, when that frontend is the only ingress.
  const value=trustAzureClientIp?req.headers['client-ip']:req.socket?.remoteAddress;
  if(typeof value!=='string')return 'unknown';
  let address=value.trim();
  if(trustAzureClientIp) {
    const endpoint=/^(\[[^\]]+\]|[0-9.]+):([0-9]{1,5})$/.exec(address);
    if(endpoint) {
      const bracketed=endpoint[1].startsWith('[');
      const ip=bracketed?endpoint[1].slice(1,-1):endpoint[1];
      const port=Number(endpoint[2]);
      if(port<1||port>65535||isIP(ip)!==(bracketed?6:4))return 'unknown';
      address=ip;
    }
  }
  if(address.includes('%'))return 'unknown';
  const version=isIP(address);
  if(version===4)return address;
  if(version!==6)return 'unknown';
  const canonical=new URL('http://['+address+']/').hostname.slice(1,-1);
  const mapped=/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if(!mapped)return canonical;
  const high=parseInt(mapped[1],16),low=parseInt(mapped[2],16);
  return [high>>8,high&255,low>>8,low&255].join('.');
}

export function createTrainerApi({
  accounts,store,allowedOrigin='https://neggy.dev',now=Date.now,requireHttps=true,trustHttpsProxy=false,trustAzureClientIp=false,ready,progression,ranked,social,tournaments,tournamentArena
}={}) {
  const attempts=new Map();
  const loginFailures=createFailureCounter({store,now,windowMs:WINDOW_MS,limit:MAX_ATTEMPTS,docId:'login-ip-attempt'});
  const passwordJobs=new Map();
  async function passwordWork(address,action){
    const total=[...passwordJobs.values()].reduce((sum,count)=>sum+count,0);
    if(total>=MAX_PASSWORD_JOBS||(passwordJobs.get(address)||0)>=MAX_PASSWORD_JOBS_PER_ADDRESS) {
      throw new TrainerError(429,'El servicio está ocupado. Inténtalo más tarde.',30);
    }
    passwordJobs.set(address,(passwordJobs.get(address)||0)+1);
    try{return await action()}finally{
      const left=(passwordJobs.get(address)||1)-1;
      if(left)passwordJobs.set(address,left);else passwordJobs.delete(address);
    }
  }
  function rateLimited(req,scope,max=MAX_ATTEMPTS,window=WINDOW_MS) {
    const key=scope+':'+rateAddress(req,trustAzureClientIp);
    const entry=attempts.get(key);
    const time=now();
    if(!entry||time>=entry.expiresAt) {
      attempts.set(key,{expiresAt:time+window,count:1});
      if(attempts.size>10000) {
        for(const [id,item] of attempts) if(time>=item.expiresAt) attempts.delete(id);
        if(attempts.size>10000){attempts.delete(key);return true}
      }
      return false;
    }
    entry.count++;
    return entry.count>max;
  }
  return async(req,res)=>{
    const origin=req.headers.origin;
    const expectedOrigin=typeof allowedOrigin==='function'?allowedOrigin(req):allowedOrigin;
    const allowedBrowserOrigin=typeof expectedOrigin==='string'&&origin===expectedOrigin;
    if(origin&&!allowedBrowserOrigin) return json(res,403,{error:'Origen no permitido.'});
    if(requireHttps&&req.socket?.encrypted!==true&&!(trustHttpsProxy&&req.headers['x-forwarded-proto']==='https')) {
      return json(res,426,{error:'La API requiere HTTPS.'});
    }
    if(allowedBrowserOrigin) {
      res.setHeader('Access-Control-Allow-Origin',expectedOrigin);
      res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Expose-Headers','Retry-After');
    }
    if(req.method==='OPTIONS') {
      if(!allowedBrowserOrigin) return json(res,403,{error:'Origen no permitido.'});
      res.writeHead(204,{
        'Access-Control-Allow-Origin':expectedOrigin,
        'Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers':'Authorization, Content-Type',
        'Access-Control-Max-Age':'600',
        'Vary':'Origin'
      });
      return res.end();
    }
    if(rateLimited(req,'trainer-api',300,60000)){
      res.setHeader('Retry-After','60');
      return json(res,429,{error:'Demasiadas consultas. Reintenta en un minuto.'});
    }
    if(ready) {
      try {await ready()} catch {return json(res,503,{error:'El almacén de cuentas no está disponible.'})}
    }
    try {
      const url=new URL(req.url,'https://api.invalid');
      const path=url.pathname;
      if(path==='/api/trainer/auth/status'&&req.method==='GET') {
        return json(res,200,{available:accounts.available,registrationEnabled:accounts.registrationEnabled});
      }
      if(path==='/api/trainer/auth/register'&&req.method==='POST') {
        if(!accounts.registrationEnabled) return json(res,403,{error:'El registro público está desactivado.'});
        if(rateLimited(req,'register')||rateLimited(null,'register-total',30)) return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req);
        if(body.browserKey!==undefined&&!allowedBrowserOrigin)throw new TrainerError(403,'Origen no permitido.');
        const result=await passwordWork(rateAddress(req,trustAzureClientIp),
          ()=>accounts.register(body.username,body.password,body.browserKey));
        return json(res,201,result.session);
      }
      if(path==='/api/trainer/auth/login'&&req.method==='POST') {
        const address=rateAddress(req,trustAzureClientIp),scope='login-ip:'+address;
        const locked=await loginFailures.blocked(scope);
        if(locked) {
          const retryAfter=Math.max(1,Math.ceil((locked-now())/1000));
          const minutes=Math.max(1,Math.ceil(retryAfter/60));
          res.setHeader('Retry-After',String(retryAfter));
          return json(res,429,{error:`Demasiados intentos fallidos. Vuelve a intentarlo en ${minutes} ${minutes===1?'minuto':'minutos'}.`});
        }
        const body=await readJson(req);
        if(body.browserKey!==undefined&&!allowedBrowserOrigin)throw new TrainerError(403,'Origen no permitido.');
        try {
          const result=await passwordWork(address,()=>accounts.login(body.username,body.password,body.browserKey));
          return json(res,200,result.session);
        } catch(cause) {
          // Solo cuentan los fallos: un entrenamiento correcto no consume la cuota de la IP.
          if(cause instanceof TrainerError&&cause.statusCode===401) await loginFailures.record(scope);
          throw cause;
        }
      }
      if(req.method==='POST'&&path.startsWith('/api/trainer/auth/session/')) {
        if(!allowedBrowserOrigin)throw new TrainerError(403,'Origen no permitido.');
        if(rateLimited(req,'browser-session',120,60000))throw new TrainerError(429,'Demasiadas renovaciones de sesión.');
        const {id,nonce,proof}=await readJson(req,1024);
        switch(path.slice('/api/trainer/auth/session/'.length)) {
          case 'challenge': return json(res,200,await accounts.sessionChallenge(id));
          case 'renew': return json(res,200,await accounts.renewSession(id,nonce,proof));
          case 'revoke':
            await accounts.revokeSession(id,proof);
            return json(res,200,{ok:true});
        }
      }
      const token=bearer(req);
      const arenaRoute=tournamentArena&&TOURNAMENT_ARENA_PATH.exec(path);
      if(arenaRoute){
        const [,id,series,action]=arenaRoute;
        if(req.method!==(action?'POST':'GET'))return json(res,404,{error:'Ruta no encontrada.'});
        if(rateLimited(req,'tournament-arena',150,60000))throw new TrainerError(429,'Demasiadas consultas al torneo.');
        const identity=await accounts.authenticate(token);
        if(rateLimited(null,'tournament-arena:'+identity.account.userId,30,60000))throw new TrainerError(429,'Demasiadas consultas al torneo.');
        if(!action)return json(res,200,await tournamentArena.status(identity,id,series));
        if(Object.keys(await readJson(req,1024)).length)throw new TrainerError(400,'La solicitud debe estar vacía.');
        const work=action==='ticket'?tournamentArena.ticket:tournamentArena.checkIn;
        return json(res,200,await work(identity,id,series));
      }
      if(tournaments&&(path===TOURNAMENTS_PATH||path.startsWith(TOURNAMENTS_PATH+'/'))){
        const match=TOURNAMENT_PATH.exec(path);
        const list=path===TOURNAMENTS_PATH;
        const join=path===TOURNAMENTS_PATH+'/join';
        const action=match?.[2];
        const sheets=action?.startsWith('sheets/');
        const write=req.method==='POST';
        if(!(write&&(list||join||action&&!sheets)||req.method==='GET'&&(list||match&&(!action||sheets)))) {
          return json(res,404,{error:'Ruta no encontrada.'});
        }
        if(rateLimited(req,write?'tournament-write':'tournament-read',write?80:150,60000)||
          join&&rateLimited(req,'tournament-code',32))throw new TrainerError(429,'Demasiadas solicitudes al torneo.');
        const {account:{userId}}=await accounts.authenticate(token);
        if(join&&rateLimited(null,'tournament-code:'+userId,8))throw new TrainerError(429,'Demasiados intentos de código.');
        if(!write){
          if(list)return json(res,200,await tournaments.list());
          return json(res,200,sheets?await tournaments.sheets(userId,match[1],action.slice(7)):
            await tournaments.detail(userId,match[1]));
        }
        const body=await readJson(req,action==='confirm'?BODY_LIMIT:2048);
        if(list)return json(res,201,await tournaments.create(userId,body));
        if(join)return json(res,200,await tournaments.join(userId,body));
        return json(res,200,await tournaments.change(userId,match[1],action,body));
      }
      if(social&&path==='/api/trainer/social/inbox'&&req.method==='GET'){
        if(rateLimited(req,'social-inbox',20,60000))throw new TrainerError(429,'Demasiadas consultas a Trainer League.');
        const {account}=await accounts.authenticate(token);
        return json(res,200,await social.inbox(account.userId));
      }
      if(social&&path==='/api/trainer/social/profile'&&req.method==='GET'){
        if(rateLimited(req,'social-profile',30,60000))throw new TrainerError(429,'Demasiadas consultas a perfiles.');
        const viewer=token?(await accounts.authenticate(token)).account.userId:undefined;
        return json(res,200,await social.profile(url.searchParams.get('code'),viewer));
      }
      if(social&&path==='/api/trainer/social'&&['GET','POST'].includes(req.method)){
        const write=req.method==='POST';
        if(rateLimited(req,write?'social-write':'social-read',write?25:30,60000)){
          throw new TrainerError(429,'Demasiadas solicitudes a Trainer League.');
        }
        const {account}=await accounts.authenticate(token);
        if(!write)return json(res,200,await social.overview(account.userId));
        await social.change(account.userId,await readJson(req,2048));
        return json(res,200,{ok:true});
      }
      if(ranked&&path==='/api/trainer/ranked'&&req.method==='GET'){
        if(rateLimited(req,'ranked',30,60000))throw new TrainerError(429,'Demasiadas consultas a Ranked.');
        const {account}=await accounts.authenticate(token);
        return json(res,200,await ranked.overview(account.userId,url.searchParams.get('season'),url.searchParams.get('ladder')??undefined,url.searchParams.get('before')));
      }
      if(ranked&&path==='/api/trainer/ranked/rewards'&&req.method==='POST'){
        if(rateLimited(req,'ranked-rewards',15,60000))throw new TrainerError(429,'Demasiadas consultas a Ranked.');
        const identity=await accounts.authenticate(token);
        const body=await readJson(req);
        return json(res,200,await ranked.claim(identity,body.season));
      }
      if(progression&&path==='/api/trainer/progression/ticket'&&req.method==='POST'){
        const identity=await accounts.authenticate(token);
        return json(res,200,{ticket:progression.ticket(identity)});
      }
      if(progression&&path==='/api/trainer/progression'&&['GET','POST'].includes(req.method)){
        const identity=await accounts.authenticate(token);
        return json(res,200,req.method==='GET'?progression.read(identity):
          await progression.save(identity,await readJson(req)));
      }
      if(path==='/api/trainer/auth/me'&&req.method==='GET') {
        const identity=await accounts.authenticate(token);
        const {account,profile,stats}=identity;
        return json(res,200,{
          library:readLibrary(account,profile),
          username:account.username,createdAt:account.createdAt,...(progression?{progressKey:account.userId}:{}),
          card:{version:profile?.cardVersion??0,displayName:profile?.displayName??account.username,avatarPokemon:profile?.avatarPokemon??25,cardTheme:profile?.cardTheme??'mar',region:profile?.region,design:profile?.design,cardUpdatedAt:profile?.cardUpdatedAt},
          stats:stats?{level:stats.level,experience:stats.experience,matches:stats.matches,wins:stats.wins}:null
        });
      }
      if(path==='/api/trainer/profile/card'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'Inicia sesión para editar la tarjeta.');
        return json(res,200,await accounts.saveCard(token,await readJson(req)));
      }
      if(path==='/api/trainer/library'&&['GET','POST'].includes(req.method)) {
        if(!token) throw new TrainerError(401,'Inicia sesión para acceder a tu colección.');
        const digest=createHash('sha256').update(token).digest('hex');
        if(rateLimited(req,'library',240,60000)||rateLimited(req,'library:'+digest,60,60000)){
          res.setHeader('Retry-After','60');
          return json(res,429,{error:'Demasiadas consultas. Reintenta en un minuto.'});
        }
        return json(res,200,await accounts.library(token,req.method==='POST'?await readJson(req,LIBRARY_LIMIT+2048):undefined));
      }
      if(path==='/api/trainer/auth/logout'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        await accounts.logout(token);
        return json(res,200,{ok:true});
      }
      if(path==='/api/trainer/auth/password'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        if(rateLimited(req,'password'))return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req),result=await passwordWork(rateAddress(req,trustAzureClientIp),
          ()=>accounts.changePassword(token,body.currentPassword,body.newPassword));
        return json(res,200,result.session);
      }
      if(path==='/api/trainer/auth/account'&&req.method==='DELETE') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        await accounts.deleteAccount(token);
        return json(res,200,{ok:true});
      }
      return json(res,404,{error:'Ruta no encontrada.'});
    } catch(cause) {
      if(cause instanceof TrainerError) {
        if(cause.statusCode===429)res.setHeader('Retry-After',String(cause.retryAfter??5));
        return json(res,cause.statusCode,{error:cause.message});
      }
      const status=Number(cause.statusCode??cause.code);
      if(status===429){res.setHeader('Retry-After','5');return json(res,429,{error:'El almacén está ocupado. Los cambios se pueden reintentar.'})}
      if([401,403,408,410,500,502,503,504].includes(status)||cause.name==='RestError')return json(res,503,{error:'El almacén de cuentas no está disponible.'});
      console.error('Error interno en la API de cuentas:',cause?.name||'Error');
      return json(res,500,{error:'No se pudo completar la solicitud.'});
    }
  };
}
