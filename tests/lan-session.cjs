const test=require('node:test');
const assert=require('node:assert/strict');
const {createBattleEngine}=require('../battle.js');

test('host authority, teams, hidden choices, stale and duplicate moves, disconnects',async()=>{
  const {Session}=await import('../lan/session.mjs');
  const s=new Session(createBattleEngine);
  const send=(id,type,fields={})=>s.receive(id,{type,...fields},id==='host');
  await assert.rejects(send('guest','create',{name:'Rival'}));
  await send('host','create',{name:'Rojo'});
  await send('guest','join',{name:'Azul'});
  await assert.rejects(send('fan','join',{name:'Fan'}));
  await assert.rejects(send('host','ready',{team:[1,1],ready:true}));
  for(const id of ['host','guest']) await send(id,'ready',{team:[1,4],ready:true});
  await assert.rejects(send('guest','start',{rival:'host'}));
  await send('host','start',{rival:'guest'});
  const action={kind:'move',index:0,turn:0,match:s.match.id};
  await assert.rejects(send('fan','action',action));
  await assert.rejects(send('guest','action',{...action,index:10}));
  await send('host','action',{...action,kind:'switch',index:1});
  assert.equal(s.snapshot('guest').match.submitted,false);
  await assert.rejects(send('host','action',action));
  await send('guest','action',action);
  assert.equal(s.match.state.p.i,1);
  assert.equal(s.match.state.a.team[0].mv[0].pp,24);
  await assert.rejects(send('guest','action',action));
  s.leave('guest');
  assert.equal(s.match.state.over,'p');
  await send('host','lobby');
  assert.equal(s.match,null);
});

test('a fainted starter is replaced by the next healthy teammate',async()=>{
  const {Session}=await import('../lan/session.mjs');
  const s=new Session(createBattleEngine);
  for(const [id,type] of [['host','create'],['guest','join']]) {
    await s.receive(id,{type,name:id},id==='host');
    await s.receive(id,{type:'ready',team:[1,7],ready:true});
  }
  await s.receive('host',{type:'start',rival:'guest'});
  const m=s.match;
  m.state.a.team[0].hp=1;
  const action={type:'action',kind:'move',index:1,match:m.id,turn:0};
  await s.receive('host',action);
  await s.receive('guest',action);
  assert.equal(m.state.a.team[0].hp,0);
  assert.equal(m.state.a.i,1);
  assert.equal(m.state.over,null);
});
