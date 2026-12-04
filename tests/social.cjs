const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {WebSocket}=require('ws');
const {MemoryStore}=require('./helpers/memory-store.cjs');
const {setup,start,individual}=require('./helpers/ranked-fixture.cjs');

const day=86_400_000;
const prefs=(alias,extra={})=>({alias,avatar:25,theme:'mar',public:false,requests:true,presence:false,invites:true,...extra});
const list=async(request,person)=>(await request('social',person)).json();
const post=(request,person,action,code)=>request('social',person,'POST',{action,code});
async function settings(request,person,alias,extra){
  const response=await request('social',person,'POST',{action:'settings',privacy:prefs(alias,extra)});
  assert.equal(response.status,200);
  return (await list(request,person)).code;
}

test('Social profiles opt in, project safe fields, respect blocks and disappear on account deletion',async t=>{
  const {request,store,trainers:[a,b]}=await setup(t);
  assert.equal((await request('social')).status,401);
  const old=await list(request,a);
  assert.equal(old.enabled,false);
  assert.equal(old.settings.presence,false);
  assert.equal(old.settings.public,false);
  assert.equal((await request('social/profile?code='+old.code)).status,404);
  const code=await settings(request,a,'Costa Azul',{public:true,avatar:7,theme:'noche'});
  const bCode=await settings(request,b,'Sierra Alta');
  assert.equal(code,old.code);
  assert.equal((await post(request,a,'request',a.account.userId)).status,400);
  assert.equal((await request('social',a,'POST',{action:'settings',privacy:{...prefs('Costa'),userId:b.account.userId}})).status,400);
  assert.equal((await request('social',a,'POST',{action:'settings',privacy:prefs('<b>Costa</b>')})).status,400);
  const profile='social/profile?code='+code;
  assert.deepEqual(await request(profile).then(res=>res.json()),{code,alias:'Costa Azul',avatar:7,theme:'noche'});
  assert.equal((await post(request,a,'block',bCode)).status,200);
  assert.equal((await request(profile,b)).status,404);
  assert.equal((await post(request,b,'request',code)).status,404);
  assert.equal((await post(request,a,'unblock',bCode)).status,200);
  assert.deepEqual((await list(request,a)).friends,[]);
  assert.equal((await request(profile,b)).status,200);
  await settings(request,a,'Costa Azul');
  assert.equal((await request(profile)).status,404);
  await settings(request,a,'Costa Azul',{public:true});
  assert.equal((await request('auth/account',a,'DELETE')).status,200);
  assert.equal((await request(profile)).status,404);
  assert.equal((await request('social',a)).status,401);
  assert.equal((await store.get(code,'trainer-social')).type,'social-retired');
  assert.equal((await request('auth/status').then(res=>res.json())).registrationEnabled,false);
});

test('Social requests are directional, bounded and atomic across races and restarts',async t=>{
  let time=start;
  const {request,store,trainers:[a,b]}=await setup(t,{now:()=>time});
  const aCode=await settings(request,a,'Costa'),bCode=await settings(request,b,'Sierra');
  assert.equal((await post(request,a,'accept',bCode)).status,404);
  const queued=await Promise.all([post(request,a,'request',bCode),post(request,a,'request',bCode)]);
  assert.ok(queued.every(result=>result.status===200));
  assert.equal((await list(request,b)).incoming.length,1);
  assert.equal((await post(request,a,'accept',bCode)).status,404);
  assert.equal((await post(request,b,'decline',aCode)).status,200);
  assert.equal((await post(request,a,'request',bCode)).status,429);
  time+=day;
  await settings(request,b,'Sierra',{requests:false});
  assert.equal((await post(request,a,'request',bCode)).status,404);
  await settings(request,b,'Sierra');
  assert.equal((await post(request,a,'request',bCode)).status,200);
  const accepted=await Promise.all([post(request,b,'accept',aCode),post(request,b,'accept',aCode)]);
  assert.ok(accepted.every(result=>result.status===200));
  const restored=new MemoryStore();restored.documents=structuredClone(store.documents);
  const {createSocial}=await import('../online/social.mjs');
  const social=createSocial({store:restored,now:()=>time});
  const received=await social.overview(b.account.userId);
  assert.deepEqual(received.friends.map(friend=>[friend.code,friend.presence]),[[aCode,'hidden']]);
  assert.equal(received.incoming.length,0);
  assert.equal((await social.overview(a.account.userId)).friends.length,1);
  await social.remove(b.account.userId);
  assert.equal((await social.overview(a.account.userId)).friends.length,0);
  await assert.rejects(social.change(b.account.userId,{action:'settings',privacy:prefs('Sierra')}),{statusCode:404});
});

test('Social send budgets persist and expired requests cannot be accepted',async()=>{
  const {createSocial,socialCode}=await import('../online/social.mjs');
  const store=new MemoryStore();let time=start;
  const service=createSocial({store,now:()=>time});
  const people=Array.from({length:11},(_,i)=>'recipient-'+i);
  for(const person of people)await service.change(person,{action:'settings',privacy:prefs(person)});
  for(const person of people.slice(0,10))await service.change('sender',{action:'request',code:socialCode(person)});
  await service.change('sender',{action:'cancel',code:socialCode(people[0])});
  const persisted=createSocial({store,now:()=>time});
  await assert.rejects(persisted.change('sender',{action:'request',code:socialCode(people.at(-1))}),{statusCode:429});
  time+=7*day;
  assert.equal((await persisted.overview(people[1])).incoming.length,0);
  await assert.rejects(persisted.change(people[1],{action:'accept',code:socialCode('sender')}),{statusCode:404});
  await persisted.change('sender',{action:'request',code:socialCode(people.at(-1))});
});

async function connect(t,root,request,person,alias){
  const ticket=person?(await request('progression/ticket',person,'POST').then(res=>res.json())).ticket:undefined;
  const ws=new WebSocket(root.replace('http','ws')+'/ws',{origin:'https://neggy.dev'});
  const inbox=[];t.after(()=>ws.terminate());
  ws.on('message',message=>inbox.push(JSON.parse(message)));
  await once(ws,'open');
  const send=(type,body={})=>ws.send(JSON.stringify({type,...body}));
  async function take(type,predicate=()=>true){
    for(let i=0;i<300;i++){
      const idx=inbox.findIndex(item=>item.type===type&&predicate(item));
      if(idx>=0)return inbox.splice(0,idx+1).at(-1);
      await delay(10);
    }
    assert.fail(`${alias} esperaba ${type}. ${JSON.stringify(inbox).slice(0,500)}`);
  }
  send('hello',{name:alias,ticket,resume:true});await take('directory');
  return {ws,send,take};
}

test('Social presence and direct invitations reuse an authenticated Online room and enforce privacy',async t=>{
  let time=start;
  const {request,root,trainers:[a,b]}=await setup(t,{now:()=>time});
  const aCode=await settings(request,a,'Costa'),bCode=await settings(request,b,'Sierra',{presence:true});
  await post(request,a,'request',bCode);await post(request,b,'accept',aCode);
  assert.equal((await list(request,a)).friends[0].presence,'offline');
  const red=await connect(t,root,request,a,'Rojo');
  const blue=await connect(t,root,request,b,'Azul');
  const guest=await connect(t,root,request,null,'Invitado');
  const directory=await red.take('directory',message=>message.players.some(p=>p.name==='Azul'));
  const blueId=directory.players.find(p=>p.name==='Azul').id;
  assert.deepEqual((await list(request,a)).friends.map(friend=>[friend.presence,friend.invite]),[['online',true]]);
  assert.equal((await list(request,b)).friends[0].presence,'hidden');
  guest.send('friend-challenge',{to:bCode});
  assert.match((await guest.take('error')).message,/disponible/);
  blue.send('friend-challenge',{to:aCode});
  assert.match((await blue.take('error')).message,/disponible/);
  await settings(request,b,'Sierra',{presence:true,invites:false});
  assert.equal((await list(request,a)).friends[0].invite,false);
  red.send('friend-challenge',{to:bCode});
  assert.match((await red.take('error')).message,/disponible/);
  await settings(request,b,'Sierra',{presence:true});
  red.send('friend-challenge',{to:bCode});
  const first=(await blue.take('directory',m=>m.invites.length>0)).invites[0];
  assert.equal(first.name,'Costa');assert.equal(first.friend,true);
  blue.send('reply',{from:first.id,accept:false});
  await red.take('notice',message=>message.message.includes('rechazó'));
  red.send('friend-challenge',{to:bCode});
  assert.match((await red.take('error')).message,/Espera/);
  time+=31_000;
  red.send('friend-challenge',{to:bCode});
  await blue.take('directory',m=>m.invites.some(i=>i.id===first.id));
  blue.send('reply',{from:first.id,accept:true});
  const [left,right]=await Promise.all([red.take('state'),blue.take('state')]);
  assert.equal(left.room,right.room);
  assert.equal(left.ranked,undefined);
  assert.equal(left.match,null);
  red.send('exit',{room:left.room});
  await blue.take('left');await red.take('directory',m=>m.room===undefined);
  time+=31_000;
  red.send('friend-challenge',{to:bCode});
  await blue.take('directory',m=>m.invites.length>0);
  assert.equal((await post(request,b,'block',aCode)).status,200);
  await blue.take('directory',m=>m.invites.length===0);
  blue.send('reply',{from:first.id,accept:true});
  assert.match((await blue.take('error')).message,/caducado/);
  red.send('challenge',{to:blueId});
  assert.match((await red.take('error')).message,/disponible/);
  assert.deepEqual((await list(request,a)).friends,[]);
  red.send('ranked-queue',{ladder:'individual',team:individual});
  await red.take('directory',m=>m.ranked?.ladder==='individual');
  blue.send('ranked-queue',{ladder:'individual',team:individual});
  await blue.take('directory',m=>m.ranked?.ladder==='individual');
});

test('Social reconciles a committed block after a lost acknowledgement',async()=>{
  const {createSocial,socialCode,canMeet}=await import('../online/social.mjs');
  const store=new MemoryStore(),changed=[];
  const service=createSocial({store,onChange:documents=>changed.push(...documents)});
  await service.change('alice',{action:'settings',privacy:prefs('Costa')});
  await service.change('bob',{action:'settings',privacy:prefs('Sierra')});
  const batch=store.batch.bind(store);
  store.batch=async(...args)=>{await batch(...args);throw Error('response lost')};
  await assert.rejects(service.change('alice',{action:'block',code:socialCode('bob')}),/response lost/);
  const [a,b]=changed.slice(-2);
  assert.ok(a.blocked.includes(b.id));
  assert.equal(canMeet(a,b),false);
  assert.equal(a.revision,2);
});
