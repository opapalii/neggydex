import {owns,progressState,unlockAchievements,validActivity} from './progression.mjs';
import {TrainerError} from './trainer-errors.mjs';

async function changeProgress(store,userId,change,now,skipDeleted=false){
  for(let attempt=0;attempt<5;attempt++){
    const [stats,account]=await Promise.all([store.get('stats',userId),store.get('account',userId)]);
    if(skipDeleted&&account?.status!=='active')return null;
    if(account?.status!=='active')throw new TrainerError(409,'La progresión de la cuenta no está disponible.');
    const state=progressState(stats);
    const founder=userId===process.env.TRAINER_FOUNDER_ID;
    unlockAchievements(state,now,founder);
    const operations=await change(state,founder);
    if(!operations)return state;
    unlockAchievements(state,now,founder);
    try{
      // Check the account version in the same transaction so deletion cannot miss a new receipt.
      const progressDoc={id:'stats',pk:userId,type:'stats',userId,matches:0,wins:0,losses:0,
        experience:0,level:1,rating:1000,rankedMatches:0,...stats,progress:state};
      await store.batch(userId,[
        {operationType:'Replace',id:account.id,ifMatch:account._etag,resourceBody:account},
        stats?{operationType:'Replace',id:stats.id,ifMatch:stats._etag,resourceBody:progressDoc}:
          {operationType:'Create',resourceBody:progressDoc},
        ...operations
      ]);
      return state;
    }catch(error){
      if(![404,409,412].includes(Number(error.statusCode??error.code)))throw error;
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
  },now);
}

export function equipReward(store,userId,kind,id,now){
  return changeProgress(store,userId,(state,founder)=>{
    if(!['title','frame','card','badge','background','intro','victory'].includes(kind)||
      typeof id!=='string'||id&&!owns(state,kind,id,founder)){
      throw new TrainerError(400,'Esta recompensa no está disponible.');
    }
    if(id)state.equipped[kind]=id;
    else delete state.equipped[kind];
    return [];
  },now);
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
  },now,true);
}

export function creditRankedSeason(store,accountId,rewards,at){
  return changeProgress(store,accountId,state=>{
    const fresh=rewards.filter(reward=>!Object.hasOwn(state.earned,reward));
    if(!fresh.length)return null;
    for(const reward of fresh)state.earned[reward]=at;
    return [];
  },at,true);
}
