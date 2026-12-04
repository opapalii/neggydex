import {TrainerError} from './trainer-errors.mjs';
import {progressState} from './progression.mjs';

export async function changeProgress(store,userId,change){
  for(let attempt=0;attempt<5;attempt++){
    const [stats,account]=await Promise.all([store.get('stats',userId),store.get('account',userId)]);
    if(account?.status!=='active'||!stats)throw new TrainerError(409,'La progresión de la cuenta no está disponible.');
    const state=progressState(stats);
    const operations=await change(state);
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
