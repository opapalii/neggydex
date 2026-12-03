const test=require('node:test');
const assert=require('node:assert/strict');
const {createBattleEngine,battleRecorder}=require('../battle.js');

const species=new Set([25,26,130]);
const moves={
  tackle:{n:'Placaje',t:'normal',c:'physical',p:40},
  thunderbolt:{n:'Rayo',t:'electric',c:'special',p:90}
};
const setup=async()=>{
  const [{Session},{prepareTeam}]=await Promise.all([import('../lan/session.mjs'),import('../lan/teams.mjs')]);
  const prepare=team=>prepareTeam(team,{
    species:id=>species.has(id),excluded:new Set(['fly']),allowedStatus:new Set(),
    heldItem:key=>key==='choiceband'||key==='leftovers',
    makeMon:(id,slugs,item)=>({
      id,name:String(id),types:[id===130?'water':'electric'],lv:50,
      st:{hp:150,atk:70,def:70,spa:80,spd:70,spe:100},
      hp:150,maxHp:150,mv:slugs.map(slug=>{
        if(!moves[slug]) throw Error('Unknown move');
        return {slug,...moves[slug],pp:25,max:25,a:100,pr:0,crit:0,st:[]};
      }),
      item:item?{k:item}:null,stg:{atk:0,def:0,spa:0,spd:0,spe:0}
    })
  });
  return new Session(createBattleEngine,prepare,battleRecorder);
};
const slot=(id,moves=['tackle'],item)=>({id,moves,item});

test('host authority, teams, hidden choices, stale and duplicate moves, disconnects',async()=>{
  const s=await setup();
  const send=(id,type,fields={})=>s.receive(id,{type,...fields},id==='host');
  await assert.rejects(send('guest','create',{name:'Rival'}));
  await send('host','create',{name:'Rojo'});
  await send('guest','join',{name:'Azul'});
  await assert.rejects(send('fan','join',{name:'Fan'}));
  await assert.rejects(send('host','ready',{team:[slot(25),slot(0)],ready:true}));
  for(const team of [
    [],Array(7).fill(slot(25)),[slot(25,['tackle','tackle'])],[slot(25,['fly'])],
    [slot(25,['../../tackle'])],[slot(25,['63'])],[slot(25,['unknown'])],[slot(25,['tackle'],'mega:charizard-mega-x')]
  ]) await assert.rejects(send('guest','ready',{team,ready:true}));
  assert.equal(s.players.get('guest').ready,false);
  await send('host','ready',{team:[slot(25),slot(26)],ready:true});
  await send('guest','ready',{team:[slot(130,['tackle','thunderbolt'],'choiceband'),...Array(5).fill(slot(25))],ready:true});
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
  assert.equal(s.match.state.a.team.length,6);
  assert.equal(s.match.state.a.team[0].lock,0);
  await assert.rejects(send('guest','action',{...action,turn:1,index:1}));
  assert.ok(s.match.events.some(e=>e[0]==='hit'));
  s.leave('guest');
  assert.equal(s.match.state.over,'p');
  await send('host','lobby');
  assert.equal(s.match,null);
});

test('a fainted Pokémon waits for a valid manual replacement',async()=>{
  const s=await setup();
  for(const [id,type] of [['host','create'],['guest','join']]) {
    await s.receive(id,{type,name:id},id==='host');
    await s.receive(id,{type:'ready',team:[slot(25,['thunderbolt','tackle']),slot(26)],ready:true});
  }
  await s.receive('host',{type:'start',rival:'guest'});
  const m=s.match;
  m.state.a.team[0].hp=1;
  const action={type:'action',kind:'move',index:1,match:m.id,turn:0};
  await s.receive('host',action);
  await s.receive('guest',action);
  assert.equal(m.state.a.team[0].hp,0);
  assert.equal(m.state.a.i,0);
  assert.equal(m.state.over,null);
  assert.deepEqual(s.snapshot('guest').match.required,['a']);
  assert.deepEqual(s.snapshot('host').match.required,[]);
  assert.equal(s.snapshot('host').match.state.a.team[1].hidden,true);
  const replace={...action,kind:'replace',turn:1,revision:1,actions:[{slot:'a',t:'switch',i:0}]};
  await assert.rejects(s.receive('guest',replace),/Acción inválida/);
  await assert.rejects(s.receive('host',replace),/Acción inválida/);
  await s.receive('guest',{...replace,actions:[{slot:'a',t:'switch',i:1}]});
  assert.equal(m.state.a.i,1);
  assert.equal(m.state.turn,1);
  assert.equal(m.revision,2);
  assert.equal(s.snapshot('host').match.state.a.team[1].id,26);
  assert.deepEqual(s.snapshot('host').match.state.a.team[1].mv,[]);
  await assert.rejects(s.receive('guest',replace),/turno/);
});
