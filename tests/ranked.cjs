const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {WebSocket}=require('ws');
const {MemoryStore}=require('./helpers/memory-store.cjs');
const {setup,schedule,start,close,individual,quiet,vgc}=require('./helpers/ranked-fixture.cjs');

const fixturePlayers=[{id:'00000000-left',alias:'Costa'},{id:'11111111-right',alias:'Sierra'}];
async function model(store=new MemoryStore(),now=()=>start+1000){
  const [{createRanked},{rankedSeasons}]=await Promise.all([import('../online/ranked.mjs'),import('../online/ranked-rules.mjs')]);
  return createRanked({store,seasons:rankedSeasons(JSON.stringify(schedule)),now});
}
const match=(id,change={})=>({id,season:'circuito',ladder:'individual',players:fixturePlayers,winner:0,turns:5,
  reason:'played',at:start+1000,...change});

test('Ranked config, divisions, ELO and bounded matchmaking range',async()=>{
  const {rankedSeasons,rankFor,eloChange,searchRange}=await import('../online/ranked-rules.mjs');
  assert.deepEqual(rankedSeasons(),[]);
  assert.equal(rankedSeasons(JSON.stringify(schedule))[0].formats.vgc,'gen9vgc2025regi');
  assert.throws(()=>rankedSeasons(JSON.stringify([...schedule,{...schedule[0],id:'duplicate'}])),/solaparse/);
  assert.throws(()=>rankedSeasons(JSON.stringify([{...schedule[0],startsAt:'2026-02-31T00:00:00Z'}])),/inválida/);
  assert.throws(()=>rankedSeasons(JSON.stringify([{...schedule[0],formats:{vgc:'gen9ou'}}])),/Formato/);
  assert.throws(()=>rankedSeasons(JSON.stringify([{...schedule[0],formats:{vgcc:'gen9ou'}}])),/Escaleras/);
  assert.throws(()=>rankedSeasons(JSON.stringify([{...schedule[0],formats:{vgc:null}}])),/Formato/);
  assert.deepEqual([802,900,1000,1100,1499,1799,2000].map(value=>rankFor(value).name),
    ['Bronce III','Bronce II','Bronce I','Plata III','Oro III','Cobalto III','Maestro']);
  assert.equal(eloChange(1000,1000,1),16);
  assert.equal(eloChange(1000,1000,0.5),0);
  assert.ok(eloChange(1200,1000,1)<eloChange(1000,1200,1));
  assert.deepEqual([0,9999,10000,30000,60000,360000].map(searchRange),[100,100,150,250,400,400]);
});

test('Ranked persists both scores atomically after lost acknowledgements and server restart',async()=>{
  const store=new MemoryStore(),service=await model(store);
  const batch=store.batch.bind(store);
  store.batch=async()=>{throw Error('interrupted before commit')};
  await assert.rejects(service.record(match('discarded')),/interrupted/);
  assert.equal(await service.score('circuito','individual',fixturePlayers[0].id),1000);
  store.batch=async(...args)=>{await batch(...args);throw Error('response lost after commit')};
  await assert.rejects(service.record(match('confirmed')),/response lost/);
  const restarted=new MemoryStore();restarted.documents=structuredClone(store.documents);
  const leaderboard=await model(restarted);
  const responses=await Promise.all(Array.from({length:5},()=>leaderboard.record(match('confirmed'))));
  assert.deepEqual(responses.map(value=>value.entries.map(entry=>entry.after)),Array(5).fill([1016,984]));
  await assert.rejects(leaderboard.record(match('confirmed',{winner:1})),/conflicto/);
  const view=await leaderboard.overview(fixturePlayers[0].id,'circuito','general');
  assert.deepEqual(view.standings.map(row=>row.rating),[1008,992]);
  assert.equal(view.ratings.individual.matches,1);
  assert.equal(view.ratings.vgc.matches,0);
  assert.equal(view.history.length,1);
  assert.equal(view.history[0].rival,'#11111111');
  assert.equal(await leaderboard.score('circuito','individual',fixturePlayers[1].id),984);
});

test('Ranked limits repeated opponents, withholds early wins and hides deleted aliases',async()=>{
  const store=new MemoryStore(),service=await model(store);
  const forfeited=await service.record(match('forfeit',{reason:'resign',turns:0}));
  assert.deepEqual(forfeited.entries.map(x=>[x.after,x.status]),[[1000,'early-win'],[984,'rated']]);
  const results=await Promise.all(['one','two','three'].map(id=>service.record(match(id))));
  assert.equal(results.filter(result=>result.entries[0].status==='rated').length,1);
  assert.equal(results.filter(result=>result.progression).length,1);
  assert.equal(forfeited.progression,false);
  const next=await service.record(match('new-day',{at:start+86400_000+1000,winner:null}));
  assert.equal(next.entries[0].status,'rated');
  const vgc=await service.record(match('separate',{ladder:'vgc',winner:1}));
  assert.deepEqual(vgc.entries.map(x=>x.after),[984,1016]);
  const {createRanked}=await import('../online/ranked.mjs');
  await createRanked({store,seasons:[],now:()=>close}).anonymize(fixturePlayers[0].id);
  const pending=await service.record(match('after-deletion',{at:start+2*86400_000}));
  assert.ok(pending.entries.every(x=>x.status==='protected'&&x.before===x.after));
  assert.deepEqual((await service.standings('circuito','general',fixturePlayers[1].id)).map(x=>x.alias),['Sierra']);
  assert.equal((await service.history('circuito','general',fixturePlayers[1].id)).history.length,7);
});

test('An early resignation alone does not unlock a seasonal cosmetic',async()=>{
  const service=await model(undefined,()=>close);
  await service.record(match('too-early',{reason:'resign',turns:0}));
  for(const player of fixturePlayers){
    const view=await service.overview(player.id,'circuito');
    assert.deepEqual(view.rewards,[]);
  }
});

test('Ranked history pages preserve the selected ladder and account with equal timestamps',async()=>{
  const service=await model();
  for(let i=0;i<24;i++)await service.record(match('page-'+String(i).padStart(2,'0')));
  await service.record(match('other-ladder',{ladder:'vgc'}));
  const first=await service.overview(fixturePlayers[0].id,'circuito','individual');
  assert.equal(first.history.length,20);
  const second=await service.overview(fixturePlayers[0].id,'circuito','individual',first.before);
  assert.equal(second.history.length,4);
  assert.equal(second.before,null);
  assert.equal(new Set([...first.history,...second.history].map(row=>row.id)).size,24);
  assert.equal((await service.overview('stranger','circuito','individual',first.before)).history.length,0);
});

test('Ranked archive awards only server-earned tiers and grants them once to the passport',async t=>{
  let time=start+5000;
  const {store,request,trainers:[a,b]}=await setup(t,{now:()=>time});
  assert.equal((await request('ranked')).status,401);
  assert.equal((await request('ranked',a,'POST',{rating:9999})).status,404);
  assert.equal((await request('ranked/rewards',a,'POST',{season:'circuito'})).status,400);
  const service=await model(store,()=>time);
  const players=[a,b].map(({account})=>({id:account.userId,alias:account.username}));
  for(let i=0;i<8;i++)await service.record(match('win-'+i,{players,at:time+i*86400_000}));
  time=close;
  const view=await request('ranked?ladder=vgc&season=circuito',b).then(res=>res.json());
  assert.equal(view.active,null);
  assert.equal(view.history.length,0);
  const post=()=>request('ranked/rewards',a,'POST',{season:'circuito'}).then(res=>res.json());
  const [first,second]=await Promise.all([post(),post()]);
  assert.deepEqual(first,second);
  assert.deepEqual(first.rewards,['ranked-bronze']);
  const progress=await request('progression',a).then(res=>res.json());
  assert.equal(progress.earned['ranked-bronze'],close);
  assert.equal(progress.earned['ranked-master'],undefined);
  const equip=await request('progression',a,'POST',{equip:{kind:'badge',id:'ranked-bronze-badge'}}).then(res=>res.json());
  assert.equal(equip.equipped.badge,'ranked-bronze-badge');
  assert.equal((await request('auth/account',a,'DELETE')).status,200);
  assert.deepEqual((await service.standings('circuito','general',b.account.userId)).map(row=>row.alias),['sierra']);
});

async function socketClient(t,root,request,trainer,name,resume){
  const ticket=trainer?await request('progression/ticket',trainer,'POST').then(res=>res.json()).then(data=>data.ticket):undefined;
  const ws=new WebSocket(root.replace('http','ws')+'/ws',{origin:'https://neggy.dev'});
  const inbox=[];
  t.after(()=>ws.terminate());
  ws.on('message',message=>inbox.push(JSON.parse(message)));
  await once(ws,'open');
  const send=(type,body={})=>ws.send(JSON.stringify({type,...body}));
  async function take(type,predicate=()=>true){
    for(let i=0;i<300;i++){
      const index=inbox.findIndex(item=>item.type===type&&predicate(item));
      if(index!==-1)return inbox.splice(0,index+1).at(-1);
      await delay(10);
    }
    assert.fail(`${name??'Reanudación'} esperaba ${type}. ${JSON.stringify(inbox).slice(0,500)}`);
  }
  if(resume)send('resume',{token:resume});
  else{send('hello',{name,ticket,resume:true});await take('directory')}
  return {ws,send,take,inbox};
}
const queued=(player,ladder,team)=>player.send('ranked-queue',{ladder,team});
const action=(player,board,choice,kind='competitive')=>player.send('action',{
  room:board.room,match:board.match.id,revision:board.match.revision,kind,choice,rating:9999,winner:'a'
});
const state=(player,predicate=()=>true)=>player.take('state',board=>board.match&&predicate(board));

test('Ranked WebSocket authenticates teams and plays an Individual result before publishing ELO',async t=>{
  const {server,root,request,trainers,store}=await setup(t);
  const [red,blue,guest]=await Promise.all([
    socketClient(t,root,request,trainers[0],'Costa'),socketClient(t,root,request,trainers[1],'Sierra'),
    socketClient(t,root,request,null,'Invitado')
  ]);
  queued(guest,'individual',individual);
  assert.match((await guest.take('error')).message,/Inicia sesión/);
  queued(red,'individual',[]);
  assert.match((await red.take('error')).message,/equipo/);
  queued(red,'individual',individual);
  await red.take('directory',m=>m.ranked?.ladder==='individual');
  const duplicate=await socketClient(t,root,request,trainers[0],'Duplicada');
  queued(duplicate,'individual',individual);
  assert.match((await duplicate.take('error')).message,/ya está/);
  queued(blue,'vgc',vgc);
  await blue.take('directory',m=>m.ranked?.ladder==='vgc');
  assert.ok(red.inbox.every(m=>m.type!=='state'));
  blue.send('idle');await blue.take('directory',m=>m.ranked===null);
  queued(blue,'individual',quiet);
  let boards=await Promise.all([state(red),state(blue)]);
  assert.equal(boards[0].ranked.ladder,'individual');
  assert.equal(boards[1].canRematch,false);
  red.send('lobby',{room:boards[0].room});
  assert.match((await red.take('error')).message,/formato y el equipo/);
  const client=[red,blue];
  let choice=2,release,intercept;
  const paused=new Promise(resolve=>{intercept=resolve});
  const hold=new Promise(resolve=>{release=resolve});
  const batch=store.batch.bind(store);
  store.batch=async(pk,operations)=>{
    if(pk==='ranked:circuito'){intercept();await hold}
    return batch(pk,operations);
  };
  for(let i=0;i<8&&!boards[0].match.state.over;i++){
    const revision=boards[0].match.revision;
    boards.forEach((board,index)=>{
      const req=board.match.request;
      if(!req||req.wait)return;
      action(client[index],board,req.teamPreview?'team 123':req.forceSwitch?'switch '+choice++:'move 1');
    });
    const updating=Promise.all(client.map(player=>state(player,s=>s.match.revision>revision)));
    if(await Promise.race([updating.then(()=>false),paused.then(()=>true)])){
      assert.ok(client.every(player=>player.inbox.every(msg=>!msg.match?.state.over)));
      release();
    }
    boards=await updating;
  }
  assert.equal(boards[0].match.state.over,'p');
  assert.deepEqual(boards.map(board=>board.ranked.result.after),[1016,984]);
  await Promise.all([red.take('progression'),blue.take('progression')]);
  const passports=await Promise.all(trainers.map(trainer=>request('progression',trainer).then(res=>res.json())));
  assert.deepEqual(passports.map(passport=>passport.verified.matches),[1,1]);
  assert.deepEqual(passports.map(passport=>passport.experience),[100,45]);
  const overview=await request('ranked?ladder=individual',trainers[0]).then(res=>res.json());
  assert.equal(overview.history[0].outcome,'win');
  assert.equal(overview.standings[0].alias,'Costa');
  assert.equal((await request('auth/status')).status,200);
  assert.equal((await request('auth/status').then(res=>res.json())).registrationEnabled,false);
  assert.ok(server.listening);
});

test('Ranked widens the queue by elapsed time and scores an explicit early resignation',async t=>{
  let time=start+5000;
  const {root,request,trainers,store}=await setup(t,{now:()=>time,users:['Costa','Sierra','Valle']});
  const [red,blue,third]=await Promise.all(trainers.map((trainer,index)=>
    socketClient(t,root,request,trainer,['Costa','Sierra','Valle'][index])));
  for(const [index,rating] of [[1,1150],[2,1600]]){
    await store.create({id:'rating:'+trainers[index].account.userId,pk:'ranked:circuito',type:'ranked-rating',
      individual:{rating,peak:rating,matches:1,wins:1,losses:0,draws:0}});
  }
  queued(red,'individual',individual);await red.take('directory',m=>m.ranked?.range===100);
  queued(blue,'individual',quiet);await blue.take('directory',m=>m.ranked?.range===100);
  assert.ok(red.inbox.every(message=>message.type!=='state'));
  time+=10_000;
  queued(third,'individual',individual);
  const boards=await Promise.all([state(red),state(blue)]);
  assert.ok(boards.every(board=>board.players.some(player=>player.name==='Sierra')));
  action(blue,boards[1],undefined,'resign');
  const [left,right]=await Promise.all([red,blue].map(player=>state(player,board=>board.match.state.over)));
  assert.equal(left.ranked.result.status,'early-win');
  assert.equal(left.ranked.result.after,1000);
  assert.ok(right.ranked.result.after<1150);
});

test('Ranked VGC resumes a disconnected client and applies a loss after the next timeout',async t=>{
  const {root,request,trainers}=await setup(t,{reconnectTTL:850});
  const [red,blue]=await Promise.all(trainers.map((trainer,i)=>socketClient(t,root,request,trainer,['Costa','Sierra'][i])));
  queued(red,'vgc',vgc);await red.take('directory',m=>m.ranked);
  queued(blue,'vgc',vgc);
  const [a,b]=await Promise.all([state(red),state(blue)]);
  action(red,a,'team 1234');
  await state(red,s=>s.match.submitted);
  blue.ws.terminate();
  await state(red,s=>s.disconnected);
  const resumed=await socketClient(t,root,request,null,null,b.resume);
  const restored=await state(resumed);
  assert.equal(restored.match.id,b.match.id);
  action(resumed,restored,'team 1234');
  const moving=await state(red,s=>s.match.state.turn===1);
  assert.equal(moving.match.request.active.length,2);
  resumed.ws.terminate();
  const finished=await state(red,s=>s.match.state.over);
  assert.match(finished.match.notice,/reconectado/);
  assert.equal(finished.ranked.result.after,1000);
  const result=await request('ranked?ladder=vgc',trainers[1]).then(res=>res.json());
  assert.equal(result.history[0].reason,'disconnect');
  assert.equal(result.ratings.vgc.rating,984);
  assert.equal(result.ratings.individual.rating,1000);
});

test('Ranked cancels dropped pairs and server restarts without fabricating a result',async t=>{
  const {root,server,request,trainers,store}=await setup(t,{reconnectTTL:150});
  async function pair(){
    const clients=await Promise.all(trainers.map((trainer,i)=>socketClient(t,root,request,trainer,['Costa','Sierra'][i])));
    queued(clients[0],'vgc',vgc);await clients[0].take('directory',m=>m.ranked);
    queued(clients[1],'vgc',vgc);
    await Promise.all(clients.map(client=>state(client)));
    return clients;
  }
  const first=await pair();first.forEach(client=>client.ws.terminate());
  await delay(260);
  const second=await pair();
  const shutdown=new Promise(resolve=>server.close(resolve));
  second.forEach(client=>client.ws.terminate());
  await shutdown;
  const restarted=new MemoryStore();restarted.documents=structuredClone(store.documents);
  const service=await model(restarted);
  const view=await service.overview(trainers[0].account.userId,'circuito','vgc');
  assert.equal(view.ratings.vgc.rating,1000);
  assert.deepEqual(view.history,[]);
});

test('Ranked and 17H recover a shared match ID without duplicate EXP or receipts',async t=>{
  const {createProgressionResults}=await import('../online/progression-results.mjs');
  const {creditMatch}=await import('../online/progression-store.mjs');
  const {store,trainers:[a,b]}=await setup(t);
  const players=[a,b].map(({account})=>({id:account.userId,alias:account.username}));
  const [left,right]=players.map(player=>player.id);
  await store.delete('stats',right);
  const result=match('shared-17h',{players});
  const service=await model(store);
  await service.record(result);
  await creditMatch(store,left,right,result.id,true,result.at);
  const cloned=new MemoryStore();cloned.documents=structuredClone(store.documents);
  const {createOnlineServer}=await import('../online/server.mjs');
  const server=createOnlineServer({trainerEnabled:true,trainerStore:cloned,rankedSchedule:'{'}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const pending=()=>cloned.get('progress:'+result.id,'ranked:circuito');
  for(let i=0;i<100&&await pending();i++)await delay(10);
  assert.equal(await pending(),null);
  const outbox=createProgressionResults(cloned);
  await outbox.record(result.id,[left,right],0,result.at);
  await Promise.all([outbox.recover(),outbox.recover(),(await model(cloned)).record(result)]);
  assert.equal(await pending(),null);
  for(const [index,id] of [left,right].entries()){
    const wins=Number(index===0);
    assert.deepEqual((await cloned.get('stats',id)).progress.verified,{matches:1,wins,rivals:1,rivalWins:wins});
    assert.ok(await cloned.get('progress-match:'+result.id,id));
  }
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/health');
  assert.equal(response.status,200);
});

test('A malformed Ranked calendar leaves trainer accounts available with a closed queue',async t=>{
  const {request,trainers:[a]}=await setup(t,{rankedSchedule:'{"bad":true}'});
  const identity=await request('auth/me',a);
  assert.equal(identity.status,200);
  const overview=await request('ranked',a).then(res=>res.json());
  assert.equal(overview.active,null);
  assert.deepEqual(overview.seasons,[]);
  assert.equal((await request('auth/status').then(res=>res.json())).registrationEnabled,false);
});

test('Ranked revalidates waiting sessions when a room is assigned',async t=>{
  const {root,request,trainers:[a,b]}=await setup(t);
  const red=await socketClient(t,root,request,a,'Costa');
  queued(red,'individual',individual);
  await red.take('directory',message=>message.ranked);
  assert.equal((await request('auth/logout',a,'POST')).status,200);
  const blue=await socketClient(t,root,request,b,'Sierra');
  queued(blue,'individual',quiet);
  const result=await blue.take('left');
  assert.match(result.message,/sesión de entrenador/);
  assert.ok(blue.inbox.every(message=>message.type!=='state'));
});

test('Ranked closes live rooms at the season cutoff without changing either ranking',async t=>{
  let time=close-1000;
  const {root,request,trainers:[a,b],store}=await setup(t,{now:()=>time});
  const red=await socketClient(t,root,request,a,'Costa'),blue=await socketClient(t,root,request,b,'Sierra');
  queued(red,'individual',individual);await red.take('directory',message=>message.ranked);
  queued(blue,'individual',quiet);
  const [board]=await Promise.all([state(red),state(blue)]);
  time=close;
  action(red,board,undefined,'resign');
  assert.match((await blue.take('left')).message,/ha terminado/);
  assert.equal(await store.get(board.match.id,'ranked:circuito'),null);
  assert.equal((await request('ranked',a).then(res=>res.json())).ratings.individual.rating,1000);
});

test('The example calendar opens and changes season at the exact UTC boundary',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {rankedSeasons}=await import('../online/ranked-rules.mjs');
  const {createRanked}=await import('../online/ranked.mjs');
  const file=await readFile(require('node:path').join(__dirname,'../docs/examples/ranked-seasons.json'),'utf8');
  const seasons=rankedSeasons(file);
  assert.deepEqual(seasons.map(item=>item.id),['2027-s01','2027-s02']);
  let time=seasons[0].start-1;
  const service=createRanked({store:new MemoryStore(),seasons,now:()=>time});
  assert.equal(service.active(),undefined);
  time++;
  assert.equal(service.active().id,'2027-s01');
  time=seasons[0].end;
  assert.equal(service.active().id,'2027-s02');
  time=seasons[1].end;
  assert.equal(service.active(),undefined);
});

test('The Cosmos procedure isolates, recovers and verifies cleanup after each process',async()=>{
  const {checkCosmosRanked,testTarget}=await import('../scripts/check-cosmos-ranked.mjs');
  const store=new MemoryStore(),run='smoke-1234567890abcdef01234567';
  const account={id:'account',pk:'existing-account',status:'active'};
  await store.create(account);
  assert.match(await checkCosmosRanked(store,'seed',run),/reversión/);
  await assert.rejects(checkCosmosRanked(store,'seed',run),/ya se usó/);
  const restarted=new MemoryStore();restarted.documents=structuredClone(store.documents);
  assert.match(await checkCosmosRanked(restarted,'recover',run),/entregas únicas/);
  assert.match(await checkCosmosRanked(restarted,'cleanup',run),/cinco particiones/);
  await checkCosmosRanked(restarted,'cleanup',run);
  assert.deepEqual([...restarted.documents.values()],[await store.get(account.id,account.pk)]);
  const partial=new MemoryStore(),create=partial.create.bind(partial);
  partial.create=doc=>doc.pk===run+'-b'?Promise.reject(Error('seed interrumpido')):create(doc);
  await assert.rejects(checkCosmosRanked(partial,'seed',run),/interrumpido/);
  await checkCosmosRanked(partial,'cleanup',run);
  assert.equal(partial.documents.size,0);
  const protectedPk=run+'-a';
  await restarted.create({id:'account',pk:protectedPk,status:'active'});
  await assert.rejects(checkCosmosRanked(restarted,'cleanup',run),/Limpieza sin confirmar/);
  assert.ok(await restarted.get('account',protectedPk));
  const env={COSMOS_SMOKE_ENDPOINT:'https://neggydex-db.documents.azure.com:443/',COSMOS_SMOKE_DATABASE:'neggydex',COSMOS_SMOKE_CONTAINER:'accounts'};
  assert.throws(()=>testTarget(env,'neggydex-db.documents.azure.com/neggydex/accounts'),/producción/);
  env.COSMOS_SMOKE_CONTAINER='test-existing';
  assert.throws(()=>testTarget(env,'otro'),/Confirma/);
  assert.equal(testTarget(env,'neggydex-db.documents.azure.com/neggydex/test-existing').containerName,'test-existing');
});


test('Ranked rejects resumption with a revoked trainer session',async t=>{
  const {root,request,trainers:[a,b]}=await setup(t,{reconnectTTL:3000});
  const red=await socketClient(t,root,request,a,'Costa'),blue=await socketClient(t,root,request,b,'Sierra');
  queued(red,'vgc',vgc);await red.take('directory',message=>message.ranked);
  queued(blue,'vgc',vgc);
  const [,board]=await Promise.all([state(red),state(blue)]);
  blue.ws.terminate();
  await state(red,message=>message.disconnected);
  assert.equal((await request('auth/logout',b,'POST')).status,200);
  const resumed=await socketClient(t,root,request,null,null,board.resume);
  assert.match((await resumed.take('error')).message,/caducado/);
});
