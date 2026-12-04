import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {CosmosClient} from '@azure/cosmos';
import {AzureCliCredential} from '@azure/identity';
import {createProgressionResults} from '../online/progression-results.mjs';
import {creditMatch,equipReward} from '../online/progression-store.mjs';
import {createSocial,socialCode} from '../online/social.mjs';
import {createRanked} from '../online/ranked.mjs';
import {createCosmosStore} from '../online/store.mjs';

const runPattern=/^smoke-[a-f0-9]{24}$/;
const steps=['seed','recover','cleanup'];
const markerId='phase-check-owner';
const markerType='phase-17-18-check';

export function testTarget(env,confirmation){
  const {COSMOS_SMOKE_ENDPOINT:endpoint,COSMOS_SMOKE_DATABASE:database,COSMOS_SMOKE_CONTAINER:containerName}=env;
  const url=new URL(endpoint);
  assert.ok(url.protocol==='https:'&&/^[a-z0-9-]+\.documents\.azure\.com$/.test(url.hostname)&&
    url.pathname==='/'&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash,'Endpoint de prueba inválido.');
  assert.ok([database,containerName].every(value=>typeof value==='string'&&/^[a-z0-9_.-]+$/i.test(value)),'Destino de prueba inválido.');
  const target=`${url.hostname}/${database}/${containerName}`;
  assert.notEqual(target.toLowerCase(),'neggydex-db.documents.azure.com/neggydex/accounts','Contenedor de producción.');
  assert.equal(confirmation,target,'Confirma el nombre completo del contenedor de prueba.');
  return {endpoint:url.origin,database,containerName};
}

export async function checkCosmosRanked(store,step,run){
  assert.ok(steps.includes(step)&&runPattern.test(run),'Paso o identificador inválido.');
  const a=run+'-a',b=run+'-b',rankedPk='ranked:'+run,casualPk='smoke-results:'+run;
  const match=run+'-individual',draw=run+'-vgc',casual=run+'-casual';
  const at=Date.UTC(2027,0,2),start=Date.UTC(2027,0,1),end=Date.UTC(2027,3,1);
  const parties=[a,b];
  const accounts=(id,rival)=>['account','stats','progress-rival:'+rival,'progress-match:'+match,'progress-match:'+casual];
  const rankDocs=[match,draw,'progress:'+match,'rollback-check','rating:'+a,'rating:'+b,
    `pair:individual:${a}:${b}`,`pair:vgc:${a}:${b}`];
  const socialPk='smoke-social:'+run;
  const social=createSocial({store,partition:socialPk,now:()=>at});
  const fixtures=new Map([[a,accounts(a,b)],[b,accounts(b,a)],[casualPk,[casual,match]],[rankedPk,rankDocs],[socialPk,parties.map(socialCode)]]);
  const list=pk=>store.query({query:'SELECT c.id FROM c WHERE c.pk = @pk',parameters:[{name:'@pk',value:pk}]},pk);
  const owner=pk=>store.get(markerId,pk);
  const owned=(pk,marker)=>assert.ok(marker?.type===markerType&&marker.run===run&&marker.pk===pk,'La partición carece de la marca de esta ejecución.');
  const ranked=createRanked({store,seasons:[{id:run,start,end}],now:()=>step==='recover'?end:at});
  const outbox=createProgressionResults(store,casualPk);
  const result={id:match,season:run,ladder:'individual',players:parties.map(id=>({id,alias:id})),winner:0,
    reason:'played',turns:5,at};
  await store.ready();
  if(step==='cleanup'){
    const checks=await Promise.allSettled([...fixtures].map(async([pk,ids])=>{
      const marker=await owner(pk),rows=await list(pk);
      if(!marker){assert.equal(rows.length,0,'Quedan documentos en una partición sin marca.');return}
      owned(pk,marker);
      assert.ok(rows.every(row=>row.id===markerId||ids.includes(row.id)),'La partición contiene documentos ajenos a la prueba.');
      for(const id of ids)await store.delete(id,pk);
      assert.deepEqual((await list(pk)).map(row=>row.id),[markerId],'Quedan documentos de la prueba.');
      await store.delete(markerId,pk,{accessCondition:{type:'IfMatch',condition:marker._etag}});
      assert.equal((await list(pk)).length,0,'La partición de prueba no quedó vacía.');
    }));
    const errors=checks.filter(check=>check.status==='rejected');
    if(errors.length)throw new AggregateError(errors.map(check=>check.reason),'Limpieza sin confirmar.');
    return 'Limpieza verificada en las cinco particiones de prueba.';
  }
  if(step==='seed'){
    for(const pk of fixtures.keys())assert.equal((await list(pk)).length,0,'El identificador de ejecución ya se usó.');
    for(const pk of fixtures.keys())await store.create({id:markerId,pk,type:markerType,run});
    for(const pk of parties)await store.create({id:'account',pk,userId:pk,type:'phase-check-account',status:'active'});
    for(const id of parties)await social.change(id,{action:'settings',privacy:{
      alias:id===a?'Costa':'Sierra',avatar:25,theme:'mar',public:id===a,requests:true,presence:false,invites:true
    }});
    await social.change(a,{action:'request',code:socialCode(b)});
    await outbox.record(casual,parties,1,at);
    const saved=await ranked.record(result);
    assert.equal(saved.progression,true);
    assert.deepEqual(saved.entries.map(entry=>entry.after),[1016,984]);
    assert.ok(await store.get('progress:'+match,rankedPk));
    const old=await store.get('rating:'+a,rankedPk);
    await ranked.record({...result,id:draw,ladder:'vgc',winner:null,turns:2});
    await assert.rejects(store.batch(rankedPk,[
      {operationType:'Create',resourceBody:{id:'rollback-check',pk:rankedPk,type:markerType}},
      {operationType:'Replace',id:old.id,ifMatch:old._etag,resourceBody:old}
    ]),{statusCode:412});
    assert.equal(await store.get('rollback-check',rankedPk),null);
    await creditMatch(store,a,b,match,true,at);
    assert.equal((await store.get('stats',a)).progress.verified.matches,1);
    assert.equal(await store.get('stats',b),null);
    return 'ELO atómico, ETag y reversión verificados. Una entrega queda pendiente para recover.';
  }
  for(const pk of fixtures.keys())owned(pk,await owner(pk));
  const saved=await store.get(match,rankedPk);
  assert.ok(saved,'Falta ejecutar seed con este identificador.');
  const replays=await Promise.all(Array.from({length:3},()=>ranked.record(result)));
  assert.ok(replays.every(replay=>replay.entries[0].after===1016));
  await assert.rejects(ranked.record({...result,winner:1}),/conflicto/);
  for(const queue of [()=>outbox.recoverRanked(undefined,rankedPk),()=>outbox.recover()]){
    assert.equal((await queue()).failed,false);
  }
  await outbox.record(match,parties,0,at);
  await outbox.record(casual,parties,1,at);
  assert.ok((await Promise.all([outbox.recover(),outbox.recover()])).every(report=>!report.failed));
  for(const id of parties){
    assert.deepEqual((await store.get('stats',id)).progress.verified,{matches:2,wins:1,rivals:1,rivalWins:1});
    assert.ok(await store.get('progress-match:'+match,id));
    assert.ok(await store.get('progress-match:'+casual,id));
  }
  for(const [id,pk] of [[casual,casualPk],[match,casualPk],['progress:'+match,rankedPk]])assert.equal(await store.get(id,pk),null);
  const overview=await ranked.overview(a,run,'general');
  assert.deepEqual(overview.standings.map(row=>row.rating),[1008,992]);
  assert.deepEqual(overview.history.map(row=>row.ladder).sort(),['individual','vgc']);
  assert.equal(overview.ratings.vgc.rating,1000);
  const identity={account:{userId:a},stats:await store.get('stats',a)};
  assert.ok((await Promise.all([ranked.claim(identity,run),ranked.claim(identity,run)]))
    .every(value=>value.rewards.length===1&&value.rewards[0]==='ranked-bronze'));
  assert.equal((await store.get('stats',a)).progress.earned['ranked-bronze'],end);
  assert.equal((await equipReward(store,a,'badge','ranked-bronze-badge',end)).equipped.badge,'ranked-bronze-badge');
  const aCode=socialCode(a),bCode=socialCode(b);
  assert.equal((await social.profile(aCode)).alias,'Costa');
  assert.equal((await social.inbox(b)).requests,1);
  await Promise.all([social.change(b,{action:'accept',code:aCode}),social.change(b,{action:'accept',code:aCode})]);
  assert.deepEqual((await social.overview(a)).friends.map(friend=>friend.code),[bCode]);
  assert.equal((await social.inbox(b)).requests,0);
  await social.change(b,{action:'block',code:aCode});
  assert.deepEqual((await social.overview(a)).friends,[]);
  await assert.rejects(social.profile(aCode,b),{statusCode:404});
  return 'Relectura, entregas únicas, recompensas, amistad y bloqueo verificados.';
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [step,run,flag,target,extra,...unknown]=process.argv.slice(2);
  try{
    assert.ok(steps.includes(step)&&runPattern.test(run)&&flag==='--confirm-target'&&(!extra||extra==='--azure-cli')&&!unknown.length);
    const config=testTarget(process.env,target);
    if(extra==='--azure-cli')config.createClient=({endpoint})=>new CosmosClient({endpoint,aadCredentials:new AzureCliCredential()});
    console.log(await checkCosmosRanked(createCosmosStore(config),step,run));
  }catch(error){
    console.error('Comprobación de Cosmos sin confirmar (%s). Revisa el paso, el destino y los permisos.',error.statusCode??error.code??error.name);
    process.exitCode=1;
  }
}
