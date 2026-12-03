const test=require('node:test');
const assert=require('node:assert/strict');

const open=()=>import('../online/competitive.mjs');
const picks='team 1234';
const format='gen9vgc2025regi';
const seed=[42,7,9,13];
const red=[
  {id:279,moves:['tailwind','protect','surf','hurricane'],ability:'Drizzle',item:'Focus Sash'},
  {id:876,species:'Indeedee-F',moves:['followme','trickroom','helpinghand','psychic'],ability:'Psychic Surge',item:'Mental Herb'},
  {id:727,moves:['fakeout','partingshot','flareblitz','protect'],ability:'Intimidate',item:'Safety Goggles'},
  {id:812,moves:['fakeout','uturn','grassyglide','protect'],ability:'Grassy Surge',item:'Assault Vest'},
  {id:1000,moves:['makeitrain','shadowball','protect'],ability:'Good as Gold',item:'Choice Specs'},
  {id:130,moves:['waterfall','taunt','protect'],ability:'Intimidate',item:'Sitrus Berry'}
];
red[3].moves.pop();
const blue=[
  {id:25,moves:['thunderbolt','fakeout','voltswitch','protect'],ability:'Static',item:'Light Ball'},
  {id:930,moves:['earthpower','substitute','protect'],ability:'Wind Rider',item:'Leftovers'},
  {id:663,moves:['bravebird','flareblitz','tailwind','quickguard'],ability:'Gale Wings',item:'Covert Cloak'},
  ...red.slice(2,5)
];
blue[1]={id:934,moves:['stealthrock','saltcure','wideguard','protect'],ability:'Purifying Salt',item:'Rocky Helmet'};

async function fixture(f=format,p=red,a=blue){
  const core=await open(),sim=await core.simulator();
  return {core,sim,game:new core.CompetitiveMatch(sim,f,p,a,seed)};
}
const choices=(game,p,a)=>{
  game.act('p','competitive',p);
  game.act('a','competitive',a);
};

test('official VGC regulation, preview, move legality and Showdown team round trip',async()=>{
  const {core,sim,game}=await fixture();
  assert.equal(game.snapshot('p').request.maxChosenTeamSize,4);
  assert.equal(game.snapshot('p').state.a.preview.length,6);
  assert.equal(game.snapshot('p').state.a.team.length,0);
  assert.throws(()=>game.act('p','competitive','team 1124'),/orden/);
  const illegal=structuredClone(red);
  illegal[0].moves.push('explosion');
  assert.throws(()=>core.validateRoster(sim,illegal,format),/válidos/);
  illegal[0].moves=['explosion'];
  assert.throws(()=>core.validateRoster(sim,illegal,format),/learn/);
  illegal[0].moves=['surf'];illegal[0].item=illegal[1].item;
  assert.throws(()=>core.validateRoster(sim,illegal,format),/same item|Item Clause/);
  const text=`Tide (Pelipper) (F) @ Focus Sash
Ability: Drizzle
Level: 50
Tera Type: Water
EVs: 252 HP / 252 SpA / 4 Spe
Modest Nature
IVs: 0 Atk
- Surf
- Tailwind`;
  const slots=core.importRoster(sim,text);
  const exported=core.exportRoster(sim,slots);
  assert.deepEqual(core.importRoster(sim,exported),slots);
  assert.match(exported,/Modest Nature/);
  assert.ok(JSON.stringify({id:'team',name:'Test',m:[...slots,...Array(5).fill(null)]}).length<4096);
  assert.throws(()=>core.validateRoster(sim,red,'__proto__'),/desconocido/);
});

test('VGC choices match the unwrapped simulator and preserve hidden requests',async()=>{
  const {core,sim,game}=await fixture();
  const raw=new sim.Battle({formatid:format,seed,
    p1:{name:'Marea P1',team:core.validateRoster(sim,red,format)},
    p2:{name:'Marea P2',team:core.validateRoster(sim,blue,format)}});
  for(const [p,a] of [[picks,picks],['move 1, move 1','move 4, move 1'],
    ['move 3 terastallize, move 2','move 1 1, move 4']]){
    choices(game,p,a);raw.choose('p1',p);raw.choose('p2',a);
    assert.deepEqual(game.battle.sides.map(s=>s.active.map(x=>x?.hp)),raw.sides.map(s=>s.active.map(x=>x?.hp)));
    assert.equal(game.battle.turn,raw.turn);
  }
  const view=game.snapshot('p');
  assert.ok(view.state.field['p-stealthrock']);
  assert.ok(view.state.field['p-tailwind']);
  assert.equal(view.state.p.team[0].tera,game.battle.p1.active[0].teraType);
  assert.equal(game.battle.p1.pokemon.length,4);
  assert.equal(game.battle.p1.pokemon[0].level,50);
  assert.equal(view.request.side.id,'p1');
  for(const mon of view.state.a.team){
    assert.equal(mon.item,undefined);
    assert.equal(mon.ability,undefined);
    assert.deepEqual(mon.mv,[]);
    assert.equal(mon.maxHp,100);
  }
  assert.ok(view.events.every(e=>JSON.stringify(e).indexOf('Light Ball')===-1));
  assert.equal(game.snapshot('a').request.side.id,'p2');
});

test('hazards layer, Wide Guard blocks spread and Showdown issues the required pivot request',async()=>{
  const {game}=await fixture();
  choices(game,'team 1432','team 2134');
  game.act('p','competitive','move 3, move 3 1');
  game.act('a','competitive','move 3, move 4');
  assert.ok(game.views.p.events.some(e=>e[0]==='say'&&/Wide Guard/.test(e[1])));
  choices(game,'move 2, move 2 1','move 1, move 4');
  const req=game.snapshot('p').request;
  if(req.forceSwitch){
    assert.ok(req.forceSwitch.includes(true));
    assert.equal(game.snapshot('a').request.wait,true);
    const outgoing=game.battle.p1.active[req.forceSwitch.indexOf(true)].name;
    const commands=req.forceSwitch.map(force=>force?'switch 3':'pass').join(', ');
    game.act('p','competitive',commands);
    assert.notEqual(game.battle.p1.active[req.forceSwitch.indexOf(true)].name,outgoing);
  }else assert.fail('Ida y Vuelta debía abrir una solicitud de sustitución');
});

test('shared session resolves a VGC battle to its result and rejects duplicate revisions',async()=>{
  const {Session}=await import('../lan/session.mjs');
  const room=new Session(null,null);
  for(const [id,kind,team] of [['host','create',red],['guest','join',blue]]){
    await room.receive(id,{type:kind,name:id},id==='host');
    await room.receive(id,{type:'ready',ready:true,competitive:format,team});
  }
  await room.receive('host',{type:'start',format,rival:'guest'});
  const play=(id,choice,revision=room.match.competition.revision)=>room.receive(id,{type:'action',kind:'competitive',choice,revision,match:room.match.id});
  await play('host',picks);
  await assert.rejects(play('host',picks),/disponible/);
  await play('guest',picks);
  await assert.rejects(play('guest',picks,0),/fase/);
  const game=room.match.competition;
  for(let turn=0;turn<150&&!game.battle.ended;turn++){
    for(const side of ['p','a']){
      const {request,submitted}=game.snapshot(side);
      if(!request||request.wait||submitted)continue;
      game.act(side,'competitive','default',true);
    }
  }
  assert.ok(game.battle.ended);
  assert.ok(['p','a','draw'].includes(room.snapshot('host').match.state.over));
  assert.equal(room.snapshot('host').match.state.over,room.snapshot('guest').match.state.over);
});

for(const f of ['gen9ou','gen9doublesou','gen9bssregi'])test(f+' finishes using the same decision protocol',async()=>{
  const roster=red.map(x=>({...x,moves:x.moves.filter(m=>m!=='followme')}));
  const {game}=await fixture(f,roster,roster);
  for(let turn=0;turn<180&&!game.battle.ended;turn++){
    for(const side of ['p','a']){
      const {request,submitted}=game.snapshot(side);
      if(!request||request.wait||submitted)continue;
      game.act(side,'competitive','default',true);
    }
  }
  assert.ok(game.battle.ended);
  assert.ok(game.battle.turn>0);
  assert.ok(['p','a','draw'].includes(game.snapshot('p').state.over));
});

test('official G and I enforce different restricted limits',async()=>{
  const {core,sim}=await fixture();
  const team=[
    {id:1007,moves:['collisioncourse','protect'],ability:'Orichalcum Pulse'},
    {id:1008,moves:['electrodrift','protect'],ability:'Hadron Engine'},
    ...red.slice(2)
  ];
  assert.throws(()=>core.validateRoster(sim,team,'gen9vgc2024regg'),/restricted/i);
  assert.equal(core.validateRoster(sim,team,format).length,6);
});

test('the USUM format exposes Mega Evolution and Z-Moves through the same requests',async()=>{
  const roster=[
    {id:6,moves:['flamethrower','protect'],item:'Charizardite X'},
    {id:25,moves:['thunderbolt','protect'],item:'Electrium Z'},
    {id:130,moves:['waterfall','protect']},{id:3,moves:['gigadrain','protect']},
    {id:149,moves:['dragonclaw','protect']},{id:59,moves:['flareblitz','protect']}
  ];
  const {game}=await fixture('gen7ou',roster,roster);
  choices(game,'team 123456','team 213456');
  assert.ok(game.snapshot('p').request.active[0].canMegaEvo);
  assert.equal(game.snapshot('a').request.active[0].canZMove[0].move,'Gigavolt Havoc');
  choices(game,'move 2 mega','move 1 zmove');
  assert.match(game.battle.p1.active[0].species.name,/Mega-X/);
  assert.ok(game.views.p.events.some(e=>e[0]==='transform'&&e[2].zPower));
});

test('all four entry hazards are projected and apply to grounded replacements',async()=>{
  const roster=[
    {id:205,moves:['stealthrock','spikes','toxicspikes','protect'],ability:'Sturdy'},
    {id:918,moves:['stickyweb','protect'],ability:'Insomnia'},
    ...red.slice(2)
  ];
  const {game}=await fixture(format,roster,red);
  choices(game,picks,picks);
  choices(game,'move 1, move 1','move 2, move 1');
  choices(game,'move 2, move 2','move 2, move 1');
  choices(game,'move 3, move 2','move 2, move 1');
  assert.deepEqual(Object.keys(game.snapshot('p').state.field).filter(k=>k.startsWith('a-')).sort(),
    ['a-spikes','a-stealthrock','a-stickyweb','a-toxicspikes']);
  choices(game,'move 2, move 2','switch 3, switch 4');
  const entrants=game.battle.p2.active;
  assert.ok(entrants.every(p=>p.hp<p.maxhp));
  assert.ok(entrants.every(p=>p.status==='psn'&&p.boosts.spe<0));
  assert.equal(game.snapshot('p').state.field['a-spikes'].layers,2);
});
