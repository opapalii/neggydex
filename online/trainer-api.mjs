import {createHash,createHmac,randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {LIBRARY_LIMIT,readLibrary} from './trainer-library.mjs';
import {TrainerError} from './trainer-errors.mjs';

const BODY_LIMIT=16*1024;
const WINDOW_MS=15*60*1000;
const MAX_ATTEMPTS=10;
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
  const match=typeof value==='string'&&/^Bearer ([A-Za-z0-9_-]{43})$/.exec(value);
  return match?.[1]||null;
}

function rateAddress(req,trustAzureClientIp) {
  if(!req)return 'global';
  // App Service overwrites Client-IP at its frontend, when that frontend is the only ingress.
  const value=trustAzureClientIp?req.headers['client-ip']:req.socket?.remoteAddress;
  if(typeof value!=='string')return 'unknown';
  const address=value.trim();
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
  accounts,allowedOrigin='https://neggy.dev',now=Date.now,requireHttps=true,trustHttpsProxy=false,trustAzureClientIp=false,ready
}={}) {
  const probeMatch=/^([a-f0-9]{32}):([0-9]{13})$/.exec(process.env.TRAINER_RATE_PROBE??'');
  const probeEnd=Number(probeMatch?.[2]);
  const probeKey=probeMatch&&probeEnd>Date.now()&&probeEnd-Date.now()<=600000?randomBytes(32):null;
  const probeWorker=probeKey?randomBytes(6).toString('hex'):null;
  const probeLabels=new WeakMap();
  let probeCount=0;
  const fingerprint=value=>createHmac('sha256',probeKey).update(value).digest('hex').slice(0,20);
  function shape(value) {
    if(typeof value!=='string')return 'ausente';
    const address=value.trim();
    if(address.includes(','))return 'lista-o-duplicado';
    const family=isIP(address);
    if(family)return 'IPv'+family;
    if(/^\[[^\]]+\]:\d+$/.test(address)||/^\d+(?:\.\d+){3}:\d+$/.test(address))return 'con-puerto';
    return address?'otro':'vacío';
  }
  function probeRequest(req,res) {
    if(!probeKey||Date.now()>=probeEnd||probeCount>=8||req.method!=='POST'||
      req.url!=='/api/trainer/auth/login'||accounts.registrationEnabled!==false)return;
    const marker=req.headers['x-neggy-probe'];
    const label=marker===probeMatch[1]+'.a'?'a':marker===probeMatch[1]+'.b'?'b':null;
    if(!label)return;
    probeCount++;
    probeLabels.set(req,label);
    const headers=Object.fromEntries(['client-ip','x-client-ip','x-forwarded-for','x-original-client-ip','forwarded'].map(name=>{
      const value=req.headers[name];
      return [name,{forma:shape(value),huella:typeof value==='string'?fingerprint(value.trim()):null}];
    }));
    res.once('finish',()=>console.info(JSON.stringify({
      evento:'trainer-rate-probe',worker:probeWorker,sonda:label,status:res.statusCode,
      modoAzure:trustAzureClientIp,socket:shape(req.socket?.remoteAddress),cabeceras:headers
    })));
  }
  const attempts=new Map();
  let passwordJobs=0,nextSweep=0;
  async function passwordWork(action){
    if(passwordJobs>=3)throw new TrainerError(429,'El servicio está ocupado. Inténtalo más tarde.');
    passwordJobs++;
    try{return await action()}finally{passwordJobs--}
  }
  function rateLimited(req,scope,max=MAX_ATTEMPTS,window=WINDOW_MS) {
    const address=rateAddress(req,trustAzureClientIp);
    const key=scope+':'+address;
    const label=probeLabels.get(req);
    const result=(blocked,count)=>{
      if(label&&['trainer-api','login'].includes(scope))console.info(JSON.stringify({
        evento:'trainer-rate-counter',worker:probeWorker,sonda:label,limite:scope,
        origen:address==='unknown'?'compartido':trustAzureClientIp?'client-ip':'socket',
        clave:fingerprint(key),intentos:count,bloqueado:blocked
      }));
      return blocked;
    };
    const entry=attempts.get(key);
    const time=now();
    if(!entry||time>=entry.expiresAt) {
      attempts.set(key,{expiresAt:time+window,count:1});
      if(attempts.size>10000) {
        for(const [id,item] of attempts) if(time>=item.expiresAt) attempts.delete(id);
        if(attempts.size>10000){attempts.delete(key);return result(true,1)}
      }
      return result(false,1);
    }
    entry.count++;
    return result(entry.count>max,entry.count);
  }
  return async(req,res)=>{
    probeRequest(req,res);
    const origin=req.headers.origin;
    if(origin&&origin!==allowedOrigin) return json(res,403,{error:'Origen no permitido.'});
    if(requireHttps&&req.socket?.encrypted!==true&&!(trustHttpsProxy&&req.headers['x-forwarded-proto']==='https')) {
      return json(res,426,{error:'La API requiere HTTPS.'});
    }
    if(origin===allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
      res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Expose-Headers','Retry-After');
    }
    if(req.method==='OPTIONS') {
      if(origin!==allowedOrigin) return json(res,403,{error:'Origen no permitido.'});
      res.writeHead(204,{
        'Access-Control-Allow-Origin':allowedOrigin,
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
      const path=new URL(req.url,'https://api.invalid').pathname;
      if(path==='/api/trainer/auth/status'&&req.method==='GET') {
        return json(res,200,{available:accounts.available,registrationEnabled:accounts.registrationEnabled});
      }
      if(path==='/api/trainer/auth/register'&&req.method==='POST') {
        if(!accounts.registrationEnabled) return json(res,403,{error:'El registro público está desactivado.'});
        if(rateLimited(req,'register')||rateLimited(null,'register-total',30)) return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req),result=await passwordWork(()=>accounts.register(body.username,body.password));
        return json(res,201,{token:result.session.token,expiresAt:result.session.expiresAt});
      }
      if(path==='/api/trainer/auth/login'&&req.method==='POST') {
        if(rateLimited(req,'login')) return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req);
        if(typeof body.username==='string'&&/^[a-zA-Z0-9_-]{3,24}$/.test(body.username)&&
          rateLimited(null,'login:'+body.username.toLowerCase(),20)){
          return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        }
        const result=await passwordWork(()=>accounts.login(body.username,body.password));
        return json(res,200,{token:result.session.token,expiresAt:result.session.expiresAt});
      }
      const token=bearer(req);
      if(path==='/api/trainer/auth/me'&&req.method==='GET') {
        const identity=await accounts.authenticate(token);
        const {account,profile,stats}=identity;
        return json(res,200,{
          library:readLibrary(account,profile),
          username:account.username,createdAt:account.createdAt,
          card:{version:profile?.cardVersion??0,displayName:profile?.displayName??account.username,avatarPokemon:profile?.avatarPokemon??25,cardTheme:profile?.cardTheme??'mar',region:profile?.region},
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
        const body=await readJson(req),result=await passwordWork(()=>accounts.changePassword(token,body.currentPassword,body.newPassword));
        return json(res,200,{token:result.session.token,expiresAt:result.session.expiresAt});
      }
      if(path==='/api/trainer/auth/account'&&req.method==='DELETE') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        await accounts.deleteAccount(token);
        return json(res,200,{ok:true});
      }
      return json(res,404,{error:'Ruta no encontrada.'});
    } catch(cause) {
      if(cause instanceof TrainerError) {
        if(cause.statusCode===429)res.setHeader('Retry-After','5');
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
