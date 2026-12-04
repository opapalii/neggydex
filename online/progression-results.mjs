import {creditMatch} from './progression-store.mjs';

export const progressionPartition='progression-results';
const pageSize=20;
const casualType='progress-result',rankedType='ranked-progress-result';

export function rankedProgressionResult(pk,matchId,players,winner,at){
  return {id:'progress:'+matchId,pk,type:rankedType,matchId,players,winner,at};
}

export function createProgressionResults(store,partition=progressionPartition){
  async function drain(pk,type,notify){
    const results=await store.query({
      query:`SELECT TOP ${pageSize} * FROM c WHERE c.type = @type ORDER BY c.at`,
      parameters:[{name:'@type',value:type}]
    },pk);
    let failed=false;
    for(const result of results){
      const {id,matchId=id,players,winner,at}=result;
      try{
        for(const [index,player] of players.entries()){
          // Deleted accounts must not stall delivery to the other player.
          await creditMatch(store,player,players[1-index],matchId,winner===index,at);
        }
        await store.delete(id,pk??result.pk);
        notify(matchId);
      }catch(error){
        failed=true;
        console.error('Reintento de progresión:',error.name);
      }
    }
    return {more:results.length===pageSize,failed};
  }
  return {
    async record(id,players,winner,at){
      const result={id,pk:partition,type:casualType,players,winner,at};
      try{
        await store.create(result);
      }catch(error){
        if(Number(error.statusCode??error.code)!==409)throw error;
        const saved=await store.get(id,partition);
        if(saved?.type!==casualType||saved.winner!==winner||saved.players?.length!==2||
          players.some((player,index)=>player!==saved.players[index]))throw error;
      }
    },
    recover(notify=()=>{}){return drain(partition,casualType,notify)},
    recoverRanked(notify=()=>{},pk){return drain(pk,rankedType,notify)}
  };
}
