import {createHash} from 'node:crypto';
import {TrainerError} from './trainer-errors.mjs';

const socialPartition='trainer-social';
const day=86_400_000;
const codePattern=/^[a-f0-9]{24}$/;
const themes=['mar','coral','noche'];
const invalid=()=>new TrainerError(400,'Revisa el código o los ajustes de Trainer League.');
const unavailable=()=>new TrainerError(404,'Ese entrenador no está disponible.');
const limited=()=>new TrainerError(429,'Has alcanzado el límite de solicitudes. Inténtalo más tarde.');
const conflict=error=>[409,412].includes(Number(error.statusCode??error.code));
const without=(list,id)=>list.filter(value=>value!==id);
export const socialCode=id=>createHash('sha256').update('neggydex-social:'+id).digest('hex').slice(0,24);
export const defaultAlias=code=>'Entrenador '+code.slice(0,8).toUpperCase();
const newMember=(id,partition)=>({id,pk:partition,type:'social-member',settings:{
  alias:defaultAlias(id),avatar:25,theme:'mar',public:false,requests:true,presence:false,invites:true
},friends:[],incoming:{},outgoing:{},blocked:[],sent:[]});
const card=member=>({code:member.id,alias:member.settings.alias,avatar:member.settings.avatar,theme:member.settings.theme});
const active=value=>value?.type==='social-member';
const retired=value=>value?.type==='social-retired';
const unset=(left,right)=>{
  left.friends=without(left.friends,right.id);
  delete left.incoming[right.id];delete left.outgoing[right.id];
};
const blocked=(a,b)=>a?.blocked?.includes(b?.id)||b?.blocked?.includes(a?.id);
export const canMeet=(a,b)=>!!a&&!!b&&!retired(a)&&!retired(b)&&!blocked(a,b);
export const canInvite=(a,b)=>active(a)&&active(b)&&canMeet(a,b)&&b.settings.presence&&b.settings.invites&&
  a.friends.includes(b.id)&&b.friends.includes(a.id);

function settings(body){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==7||
    !['public','requests','presence','invites'].every(key=>typeof body[key]==='boolean')||
    !Number.isInteger(body.avatar)||body.avatar<1||body.avatar>1025||!themes.includes(body.theme)||typeof body.alias!=='string')throw invalid();
  const alias=body.alias.trim().normalize('NFC');
  if(!/^[\p{L}\p{M}\p{N} _-]{1,24}$/u.test(alias)||alias.length>24)throw invalid();
  return {alias,avatar:body.avatar,theme:body.theme,public:body.public,requests:body.requests,presence:body.presence,invites:body.invites};
}
function prune(doc,time){
  for(const key of ['incoming','outgoing']){
    doc[key]=Object.fromEntries(Object.entries(doc[key]).filter(([,at])=>time-at<7*day));
  }
  doc.sent=doc.sent.filter(entry=>time-entry.at<day);
  return doc;
}
function write(previous,resourceBody){
  return previous?{operationType:'Replace',id:previous.id,ifMatch:previous._etag,resourceBody}:
    {operationType:'Create',resourceBody};
}

export function createSocial({store,partition=socialPartition,now=Date.now,presence=()=>null,onChange=()=>{}}){
  const get=code=>store.get(code,partition);
  const commit=async changes=>{
    const operations=changes.map(([before,after])=>write(before,{...after,revision:(before?.revision??0)+1}));
    try{await store.batch(partition,operations)}catch(error){
      if(!conflict(error)){
        const current=await Promise.allSettled(changes.map(([,after])=>get(after.id)));
        onChange(current.flatMap(item=>item.status==='fulfilled'&&item.value?[item.value]:[]));
      }
      throw error;
    }
    onChange(operations.map(operation=>operation.resourceBody));
  };
  async function members(ids){
    if(!ids.length)return [];
    const parameters=ids.map((value,index)=>({name:'@contact'+index,value}));
    return store.query({query:`SELECT * FROM c WHERE c.id IN (${parameters.map(item=>item.name).join(', ')})`,parameters},partition);
  }
  return {
    async get(accountId){
      const code=socialCode(accountId);
      return await get(code)??newMember(code,partition);
    },
    async inbox(accountId){
      const doc=await get(socialCode(accountId));
      if(retired(doc))throw unavailable();
      return {requests:doc?Object.keys(prune(doc,now()).incoming).length:0};
    },
    async overview(accountId){
      const code=socialCode(accountId),stored=await get(code);
      if(retired(stored))throw unavailable();
      const doc=prune(stored??newMember(code,partition),now());
      const ids=[...new Set([...doc.friends,...Object.keys(doc.incoming),...Object.keys(doc.outgoing)])];
      const found=new Map((await members(ids)).map(item=>[item.id,item]));
      const contacts=(keys,keep)=>keys.flatMap(key=>{
        const other=found.get(key);
        return active(other)&&canMeet(doc,other)&&keep(other)?[other]:[];
      });
      const friends=await Promise.all(contacts(doc.friends,other=>other.friends.includes(code)).map(async other=>{
        const available=other.settings.presence?await presence(other.id):null;
        return {...card(other),public:other.settings.public,presence:other.settings.presence?(available?'online':'offline'):'hidden',
          invite:!!available?.available&&canInvite(doc,other)};
      }));
      const pending=(direction,reverse)=>contacts(Object.keys(doc[direction]),other=>code in prune(other,now())[reverse]).map(card);
      return {enabled:!!stored,code,settings:doc.settings,friends,incoming:pending('incoming','outgoing'),
        outgoing:pending('outgoing','incoming'),blocked:doc.blocked.map(id=>({code:id,alias:id}))};
    },
    async profile(code,viewer){
      if(!codePattern.test(code??''))throw unavailable();
      const viewerCode=viewer&&socialCode(viewer);
      const [doc,me]=await Promise.all([get(code),viewerCode&&get(viewerCode)]);
      if(!active(doc)||!doc.settings.public||retired(me)||blocked(doc,me))throw unavailable();
      return card(doc);
    },
    async change(accountId,body){
      const {action,code,privacy}=body;
      const id=socialCode(accountId);
      if(action==='settings' ? Object.keys(body).length!==2 :
        !['request','accept','decline','cancel','remove','block','unblock'].includes(action)||Object.keys(body).length!==2||
        typeof code!=='string'||!codePattern.test(code)||code===id)throw invalid();
      const nextSettings=action==='settings'?settings(privacy):null;
      for(let attempt=0;attempt<5;attempt++){
        const [previous,other]=await Promise.all([get(id),nextSettings?null:get(code)]);
        if(retired(previous))throw unavailable();
        const at=now(),me=prune(previous?structuredClone(previous):newMember(id,partition),at);
        const peer=active(other)?prune(structuredClone(other),at):null;
        const changes=[[previous,me]];
        if(nextSettings){
          me.settings=nextSettings;
        }else if(action==='unblock'){
          if(!me.blocked.includes(code))return;
          me.blocked=without(me.blocked,code);
        }else if(action==='block'){
          if(me.blocked.includes(code))return;
          if(me.blocked.length>=50)throw limited();
          me.blocked.push(code);
          unset(me,{id:code});
          if(peer){unset(peer,me);changes.push([other,peer])}
        }else{
          if(!peer||!canMeet(me,peer))throw unavailable();
          changes.push([other,peer]);
          switch(action){
            case 'request':
              if(me.friends.includes(code)||code in me.outgoing)return;
              if(code in me.incoming)throw new TrainerError(409,'Ya tienes una solicitud de este entrenador.');
              if(!peer.settings.requests||Object.keys(peer.incoming).length>=20)throw unavailable();
              if(me.sent.length>=10||Object.keys(me.outgoing).length>=10||me.sent.some(entry=>entry.code===code))throw limited();
              me.outgoing[code]=at;peer.incoming[id]=at;me.sent.push({code,at});
              break;
            case 'accept':
              if(me.friends.includes(code))return;
              if(!(code in me.incoming)||!(id in peer.outgoing))throw unavailable();
              if(me.friends.length>=30||peer.friends.length>=30)throw limited();
              unset(me,peer);unset(peer,me);me.friends.push(code);peer.friends.push(id);
              break;
            case 'decline':
              if(!(code in me.incoming))return;
              delete me.incoming[code];delete peer.outgoing[id];
              break;
            case 'cancel':
              if(!(code in me.outgoing))return;
              delete me.outgoing[code];delete peer.incoming[id];
              break;
            case 'remove':
              if(!me.friends.includes(code))return;
              unset(me,peer);unset(peer,me);
              break;
          }
        }
        try{await commit(changes);return}catch(error){if(!conflict(error))throw error}
      }
      throw new TrainerError(409,'La lista cambió. Vuelve a intentarlo.');
    },
    async remove(accountId){
      const id=socialCode(accountId);
      for(let attempt=0;attempt<5;attempt++){
        const doc=await get(id);
        if(retired(doc))return;
        const changes=[[doc,{id,pk:partition,type:'social-retired'}]];
        if(active(doc)){
          const neighbors=[...new Set([...doc.friends,...Object.keys(doc.incoming),...Object.keys(doc.outgoing)])];
          for(const other of await members(neighbors)){
            if(!active(other))continue;
            const updated=structuredClone(other);unset(updated,doc);changes.push([other,updated]);
          }
        }
        try{await commit(changes);return}catch(error){if(!conflict(error))throw error}
      }
      throw new TrainerError(409,'La lista cambió. Vuelve a intentar el borrado.');
    }
  };
}
