import {progressState,validActivity} from './progression.mjs';
import {TrainerError} from './trainer-errors.mjs';
import {progressState} from './progression.mjs';

export async function changeProgress(store,userId,change){
  for(let attempt=0;attempt<5;attempt++){
    const [stats,account]=await Promise.all([store.get('stats',userId),store.get('account',userId)]);
    if(account?.status!=='active'||!stats)throw new TrainerError(409,'La progresión de la cuenta no está disponible.');
    if(!stats)throw new TrainerError(404,'No se encontró el registro del entrenador.');
    const state=progressState(stats);
    const operations=await change(state);
    if(!operations)return state;
    if(!operations)return state;
    try{
      // The stats document already exists. Its conditional replacement also prevents
      // a delayed match result from recreating documents after account deletion.
      await store.batch(userId,[
        {operationType:'Replace',id:stats.id,ifMatch:stats._etag,resourceBody:{...stats,progress:state}},
        ...operations
      ]);
      return state;
    }catch(error){
      if(![409,412].includes(Number(error.statusCode??error.code)))throw error;
    }
  }
  throw new TrainerError(409,'El progreso cambió. Vuelve a intentarlo.');
}

export async function saveActivity(store,accountId,keys,now){
  if(!Array.isArray(keys)||keys.length>40||!keys.every(validActivity)){
    throw new TrainerError(400,'La actividad no es válida.');
  }
  return changeProgress(store,accountId,state=>{
    const fresh=keys.filter(key=>!Object.hasOwn(state.activity,key));
    if(!fresh.length)return null;
    for(const key of fresh)state.activity[key]=now;
    return [];
  });
}

export async function creditMatch(store,accountId,opponentId,matchId,won,now){
  if(accountId===opponentId)return null;
  const receipt='progress-match:'+matchId,rival='progress-rival:'+opponentId;
  return changeProgress(store,accountId,async state=>{
    if(await store.get(receipt,accountId))return null;
    const known=await store.get(rival,accountId);
    state.verified.matches++;
    state.verified.wins+=Number(won);
    if(!known)state.verified.rivals++;
    if(won&&!known?.won)state.verified.rivalWins++;
    const create=(id,type,extra)=>({operationType:'Create',resourceBody:{id,pk:accountId,type,...extra}});
    return [
      create(receipt,'progress-match',{at:now}),
      ...(!known?[create(rival,'progress-rival',{won})]:won&&!known.won?[
        {operationType:'Replace',id:rival,ifMatch:known._etag,resourceBody:{...known,won:true}}
      ]:[])
    ];
  });
}
