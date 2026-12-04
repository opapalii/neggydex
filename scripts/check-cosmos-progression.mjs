import assert from 'node:assert/strict';
import {CosmosClient} from '@azure/cosmos';
import {AzureCliCredential} from '@azure/identity';
import {createProgressionResults} from '../online/progression-results.mjs';
import {creditMatch} from '../online/progression-store.mjs';
import {createCosmosStore} from '../online/store.mjs';

const [step,run,...flags]=process.argv.slice(2);
if(!['seed','recover','cleanup'].includes(step)||!/^17h-[a-z0-9-]{8,48}$/.test(run??'')||
  !flags.includes('--confirm-fixtures')){
  console.log('Uso: node scripts/check-cosmos-progression.mjs seed|recover|cleanup 17h-ID --confirm-fixtures [--azure-cli]');
  process.exitCode=2;
}else{
  const store=createCosmosStore(flags.includes('--azure-cli')?{
    createClient:({endpoint})=>new CosmosClient({endpoint,aadCredentials:new AzureCliCredential()})
  }:undefined);
  const [a,b]=[run+'-a',run+'-b'],partition='smoke-results:'+run,id='match:'+run;
  const results=createProgressionResults(store,partition);
  try{
    await store.ready();
    if(step==='seed'){
      const at=Date.now();
      for(const pk of [a,b])await store.create({id:'account',pk,userId:pk,type:'progression-smoke',status:'active'});
      await results.record(id,[a,b],0,at);
      await creditMatch(store,a,b,id,true,at);
      assert.equal((await store.get('stats',a)).progress.verified.wins,1);
      assert.equal(await store.get('stats',b),null);
      console.log('Resultado persistido y entregado solo al primer participante.');
    }else if(step==='recover'){
      const result=await store.get(id,partition);
      assert.ok(result,'Falta ejecutar seed con este identificador.');
      assert.equal((await results.recover()).failed,false);
      await results.record(id,[a,b],0,result.at);
      await Promise.all([results.recover(),results.recover()]);
      assert.equal(await store.get(id,partition),null);
      for(const [index,pk] of [a,b].entries()){
        const wins=Number(index===0);
        assert.deepEqual((await store.get('stats',pk)).progress.verified,{matches:1,wins,rivals:1,rivalWins:wins});
        assert.ok(await store.get('progress-match:'+id,pk));
      }
      console.log('Recuperación y reintentos concurrentes verificados en Cosmos DB.');
    }else{
      await store.delete(id,partition);
      for(const [pk,opponent] of [[a,b],[b,a]]){
        for(const doc of ['progress-match:'+id,'progress-rival:'+opponent,'stats','account'])await store.delete(doc,pk);
      }
      console.log('Datos de prueba retirados.');
    }
  }catch(error){
    console.error('Falló la prueba de Cosmos (%s). Revisa la configuración y los permisos de datos.',error.statusCode??error.code??error.name);
    process.exitCode=1;
  }
}
