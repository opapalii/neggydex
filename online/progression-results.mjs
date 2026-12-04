import {creditMatch} from './progression-store.mjs';

const type='progress-result';
const pageSize=20;
const pending={
  query:`SELECT TOP ${pageSize} * FROM c WHERE c.type = @type ORDER BY c.at`,
  parameters:[{name:'@type',value:type}]
};

export function createProgressionResults(store,partition='progression-results'){
  return {
    async record(id,players,winner,at){
      const result={id,pk:partition,type,players,winner,at};
      try{
        await store.create(result);
      }catch(error){
        if(Number(error.statusCode??error.code)!==409)throw error;
        const saved=await store.get(id,partition);
        if(saved?.type!==type||saved.winner!==winner||saved.players?.length!==2||
          players.some((player,index)=>player!==saved.players[index]))throw error;
      }
    },
    async recover(notify=()=>{}){
      const results=await store.query(pending,partition);
      let failed=false;
      for(const result of results){
        const {id,players,winner,at}=result;
        try{
          for(const [index,player] of players.entries()){
            // Deleted accounts must not stall delivery to the other player.
            await creditMatch(store,player,players[1-index],id,winner===index,at);
          }
          await store.delete(id,partition);
          notify(id);
        }catch(error){
          failed=true;
          console.error('Reintento de progresión:',error.name);
        }
      }
      return {more:results.length===pageSize,failed};
    }
  };
}
