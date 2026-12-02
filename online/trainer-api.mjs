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

async function readJson(req) {
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) {
    throw new TrainerError(415,'Se esperaba contenido JSON.');
  }
  const chunks=[];
  let length=0;
  for await(const chunk of req) {
    length+=chunk.length;
    if(length>BODY_LIMIT) throw new TrainerError(413,'La solicitud supera el tamaño permitido.');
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

export function createTrainerApi({
  accounts,allowedOrigin='https://neggy.dev',now=Date.now,requireHttps=true,ready
}={}) {
  const attempts=new Map();
  function rateLimited(req,scope) {
    const key=scope+':'+(req.socket?.remoteAddress||'unknown');
    const entry=attempts.get(key);
    const time=now();
    if(!entry||time-entry.start>=WINDOW_MS) {
      attempts.set(key,{start:time,count:1});
      if(attempts.size>10000) {
        for(const [id,item] of attempts) if(time-item.start>=WINDOW_MS) attempts.delete(id);
      }
      return false;
    }
    entry.count++;
    return entry.count>MAX_ATTEMPTS;
  }
  return async(req,res)=>{
    const origin=req.headers.origin;
    if(origin&&origin!==allowedOrigin) return json(res,403,{error:'Origen no permitido.'});
    if(requireHttps&&req.socket?.encrypted!==true&&req.headers['x-forwarded-proto']!=='https') {
      return json(res,426,{error:'La API requiere HTTPS.'});
    }
    if(origin===allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin',allowedOrigin);
      res.setHeader('Vary','Origin');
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
    if(ready) {
      try {await ready()} catch {return json(res,503,{error:'El almacén de cuentas no está disponible.'})}
    }
    try {
      const path=new URL(req.url,'https://api.invalid').pathname;
      if(path==='/api/trainer/auth/status'&&req.method==='GET') {
        return json(res,200,{available:accounts.available,registrationEnabled:accounts.registrationEnabled});
      }
      if(path==='/api/trainer/auth/register'&&req.method==='POST') {
        if(rateLimited(req,'register')) return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req),result=await accounts.register(body.username,body.password);
        return json(res,201,{token:result.session.token,expiresAt:result.session.expiresAt});
      }
      if(path==='/api/trainer/auth/login'&&req.method==='POST') {
        if(rateLimited(req,'login')) return json(res,429,{error:'Demasiadas solicitudes. Inténtalo más tarde.'});
        const body=await readJson(req),result=await accounts.login(body.username,body.password);
        return json(res,200,{token:result.session.token,expiresAt:result.session.expiresAt});
      }
      const token=bearer(req);
      if(path==='/api/trainer/auth/me'&&req.method==='GET') {
        const identity=await accounts.authenticate(token);
        const {account,profile,stats}=identity;
        return json(res,200,{
          username:account.username,createdAt:account.createdAt,
          card:{displayName:profile?.displayName??account.username,avatarPokemon:profile?.avatarPokemon??25,cardTheme:profile?.cardTheme??'mar',region:profile?.region},
          stats:stats?{level:stats.level,experience:stats.experience,matches:stats.matches,wins:stats.wins}:null
        });
      }
      if(path==='/api/trainer/profile/card'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'Inicia sesión para editar la tarjeta.');
        return json(res,200,await accounts.saveCard(token,await readJson(req)));
      }
      if(path==='/api/trainer/auth/logout'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        await accounts.logout(token);
        return json(res,200,{ok:true});
      }
      if(path==='/api/trainer/auth/password'&&req.method==='POST') {
        if(!token) throw new TrainerError(401,'La sesión no es válida o ha caducado.');
        const body=await readJson(req),result=await accounts.changePassword(token,body.currentPassword,body.newPassword);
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
        return json(res,cause.statusCode,{error:cause.message});
      }
      console.error('Error interno en la API de cuentas:',cause?.name||'Error');
      return json(res,500,{error:'No se pudo completar la solicitud.'});
    }
  };
}
