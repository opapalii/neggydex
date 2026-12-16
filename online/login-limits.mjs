import {TrainerError} from './trainer-errors.mjs';

export const FIFTEEN_MINUTES=15*60*1000;
const concurrent=cause=>[404,409,412].includes(Number(cause.statusCode??cause.code));

// Contador de fallos consecutivos. Con almacén vive en el propio store, así que sobrevive al
// reinicio del servidor y se comparte entre instancias; sin él cae a un Map del proceso.
export function createFailureCounter({store,now=Date.now,windowMs=FIFTEEN_MINUTES,limit,blockMs=windowMs,docId}) {
  const local=new Map();
  const durable=()=>!!store?.enabled;

  async function read(key) {
    return durable()?await store.get(docId,key):local.get(key)||null;
  }

  async function blocked(key) {
    const saved=await read(key);
    return saved?.blockedUntil>now()?saved.blockedUntil:0;
  }

  async function record(key) {
    for(let attempt=0;attempt<5;attempt++) {
      const time=now(),saved=await read(key);
      const doc=saved?{...saved}:{id:docId,pk:key,type:'login-throttle'};
      if(!saved||time-saved.windowStart>=windowMs) {
        doc.failures=0;doc.windowStart=time;doc.blockedUntil=0;doc.createdAt=time;
      }
      doc.failures+=1;
      if(doc.failures>=limit) doc.blockedUntil=time+blockMs;
      doc.ttl=Math.max(1,Math.ceil((Math.max(doc.windowStart+windowMs,doc.blockedUntil)-time)/1000));
      try {
        if(!durable()) {
          local.set(key,doc);
          return doc.blockedUntil;
        }
        const written=saved?await store.replace(doc,{accessCondition:{type:'IfMatch',condition:saved._etag}})
          :await store.create(doc);
        return written.blockedUntil;
      } catch(cause) {
        if(!concurrent(cause)) throw cause;
      }
    }
    throw new TrainerError(409,'El inicio de sesión cambió. Vuelve a intentarlo.');
  }

  async function reset(key) {
    const saved=await read(key);
    if(!saved) return;
    try {
      if(!durable()) local.delete(key);
      else await store.delete(docId,key,saved._etag?{accessCondition:{type:'IfMatch',condition:saved._etag}}:undefined);
    } catch {
      // Un almacén caído no debe convertir un inicio correcto en un error: el contador caduca solo.
    }
  }

  return {blocked,record,reset};
}