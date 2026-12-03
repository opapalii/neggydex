const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');

const html = readFileSync('index.html','utf8');
const engine = html.slice(html.indexOf('const B='),html.indexOf('const BD='));
const core = readFileSync('battle.js','utf8');

function battle(){
  const context = vm.createContext({crypto,structuredClone});
  const state = vm.runInContext(`
    ${core}
    const events=[],cache={},FC={};
    const UI=new Proxy({}, {get:(_,name)=>async (...args)=>events.push([name,...args])});
    ${engine}
    const BE=createBattleEngine(B,UI);
    const pokemon=(name, types=['normal'])=>({
      name,types,hp:160,maxHp:160,lv:50,st:{atk:70,def:70,spa:70,spd:70,spe:70},
      stg:zeroStages(),mv:[move('tackle')],tx:1
    });
    function move(slug,options={}){
      return {slug,n:slug,t:'normal',c:'physical',a:100,p:40,pp:10,pr:0,crit:0,st:[],...options};
    }
    const p=pokemon('Jugador'),a=pokemon('Rival');
    B.p.team=[p];B.a.team=[a];
    let seed=2026;
    Math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
    ({BE,BAI,B,p,a,move,events})
  `,context);
  return {...state,random:value=>{context.roll=value;vm.runInContext('Math.random=()=>roll',context)}};
}

test('accuracy stages, Thunder Wave immunity and Gen VI burn / paralysis',async()=>{
  const {BE,p,a,move,random}=battle();
  await BE.stages('p',[['accuracy',-1]]);
  assert.equal(BE.accuracy(p,a,p.mv[0]),75);
  random(.8);
  await BE.exec('p',p.mv[0]);
  assert.equal(a.hp,160);
  assert.equal(p.mv[0].pp,9);
  a.types=['ground'];
  await BE.exec('p',move('thunder-wave',{t:'electric',c:'status',ail:'paralysis',a:null}));
  assert.equal(a.status,undefined);
  p.status='brn';
  a.status='par';
  assert.equal(BE.eff(a,'spe'),17.5);
  await BE.endTurn();
  assert.equal(p.hp,140);
});

test('Protect blocks this turn, can fail on repeat and expires the following turn',async()=>{
  const {BE,p,a,move,random,events}=battle();
  p.mv.push(move('protect',{c:'status',pr:4,tg:'user',a:null}));
  await BE.turn({t:'move',i:1},{t:'move',i:0});
  assert.equal(p.hp,160);
  assert.ok(events.some(([,line])=>typeof line==='string'&&line.includes('bloqueó')));
  random(.9);
  await BE.turn({t:'move',i:1},{t:'move',i:0});
  assert.ok(p.hp<160);
  assert.equal(p.protectStreak,0);
  const hp=p.hp;
  await BE.turn({t:'move',i:0},{t:'move',i:0});
  assert.ok(p.hp<hp);
  assert.equal(p.mv[1].pp,8);
});

test('Choice lock with exhausted PP forces Struggle and critical ignores adverse stages',async()=>{
  const {BE,BAI,p,a,move}=battle();
  a.item={k:'choiceband'};
  a.lock=0;
  a.mv[0].pp=0;
  a.mv.push(move('other'));
  assert.equal(BE.canSelect(a,1),false);
  assert.equal(BAI.actions(['a'],'hard',false)[0].i,-1);
  assert.equal(BE.moveOf('a',-1).slug,'struggle');
  const crit=BE.calc(p,a,p.mv[0],{crit:true}).dmg;
  p.stg.atk=-2;
  a.stg.def=2;
  assert.equal(BE.calc(p,a,p.mv[0],{crit:true}).dmg,crit);
  assert.ok(BE.calc(p,a,p.mv[0]).dmg<crit);
});

test('a knockout ends combat and cancels the slower action',async()=>{
  const {BE,B,p,a,random}=battle();
  random(.5);
  p.st.spe=200;
  a.hp=1;
  await BE.turn({t:'move',i:0},{t:'move',i:0});
  assert.equal(B.over,'p');
  assert.equal(a.fainted,true);
  assert.equal(a.mv[0].pp,10);
  assert.equal(p.hp,160);
});

test('voluntary switches go first, then priority, then speed with no duplicate actions',async()=>{
  const {BE,B,p,a,move,events,random}=battle();
  random(.6);
  p.st.spe=200;
  a.st.spe=30;
  a.mv.push(move('quick-attack',{pr:1}));
  await BE.turn({t:'move',i:0},{t:'move',i:1});
  assert.match(events.filter(e=>e[0]==='say')[0][1],/quick-attack/);
  const bench=structuredClone(p);
  bench.name='Sustituto';
  B.p.team.push(bench);
  events.length=0;
  await BE.turn({t:'switch',i:1},{t:'move',i:1});
  assert.equal(B.p.i,1);
  assert.match(events.filter(e=>e[0]==='say')[0][1],/retiró/);
  assert.ok(bench.hp<p.hp);
  events.length=0;
  bench.st.spe=200;
  const resolving=BE.turn({t:'move',i:0},{t:'move',i:0});
  assert.equal(await BE.turn({t:'move',i:0},{t:'move',i:0}),false);
  assert.equal(await resolving,true);
  assert.match(events.find(([kind])=>kind==='say')[1],/Sustituto usó/);
  assert.equal(B.turn,3);
});

const action=(slot,i=0,target)=>({t:'move',slot,i,target});
const swap=(slot,i)=>({t:'switch',slot,i});
function doubles(){
  const game=battle(),{B,p,a}=game;
  B.format='doubles';
  for(const [side,mon] of [['p',p],['a',a]]){
    B[side].j=1;
    B[side].team.push(...Array.from({length:3},(_,i)=>({...structuredClone(mon),name:side+(i+2)})));
  }
  game.random(.6);
  return game;
}

test('doubles resolve slot targets and validate simultaneous replacements without reuse',async()=>{
  const {BE,B,p,a,move,events}=doubles();
  const p2=BE.act('p2'),a2=BE.act('a2');
  p.st.spe=200;p2.st.spe=180;
  a.hp=1;a2.hp=1;
  p.mv=[move('placaje',{tg:'selected-pokemon'})];
  p2.mv=[move('ataque-rápido',{tg:'selected-pokemon',pr:1})];
  assert.equal(BE.valid('p',[action('p',0),action('p2',0,'a')]),false);
  assert.equal(BE.valid('p',[action('p',0,'p'),action('p2',0,'a')]),false);
  await BE.turn([action('p',0,'a'),action('p2',0,'a2')],[action('a',0,'p'),action('a2',0,'p')]);
  assert.deepEqual([...BE.required('a')],['a','a2']);
  assert.ok(events.some(([kind,slot])=>kind==='faint'&&slot==='a2'));
  assert.equal(await BE.replace([],[swap('a',2),swap('a2',2)]),false);
  assert.equal(await BE.replace([],[swap('a',0),swap('a2',3)]),false);
  assert.equal(await BE.replace([],[swap('a',2),swap('a2',3)]),true);
  assert.equal(B.a.i,2);
  assert.equal(B.a.j,3);
  assert.equal(B.turn,1);
  assert.equal(B.over,null);
});

test('spread damage, recoil and residual damage can settle both sides together',async()=>{
  const {BE,B,p,a,move}=doubles();
  p.hp=1;
  p.st.spe=200;
  p.mv=[move('surf',{tg:'all-other-pokemon',c:'special',rec:25})];
  for(const side of ['p','a'])B[side].team.forEach((m,i)=>{
    if(i>0||side==='a')m.hp=1;
    if(i>1)m.fainted=true;
  });
  await BE.turn([action('p'),action('p2',0,'a')],[action('a',0,'p'),action('a2',0,'p')]);
  assert.equal(B.over,'draw');
  assert.equal(a.hp,0);
  assert.equal(BE.act('a2').hp,0);
  const residual=battle();
  residual.p.hp=1;residual.p.status='psn';
  residual.a.hp=1;residual.a.status='brn';
  await residual.BE.endTurn();
  assert.equal(residual.B.over,'draw');
});

test('pivot pauses the queue, resumes against the new target and applies residuals once',async()=>{
  const {BE,B,p,a,move,random}=battle();
  random(.6);
  p.st.spe=200;
  p.mv=[move('u-turn',{tg:'selected-pokemon'})];
  const bench=structuredClone(p);
  B.p.team.push(bench);
  a.status='psn';a.hp=160;
  assert.equal(await BE.turn({t:'move',i:0},{t:'move',i:0}),true);
  assert.deepEqual([...BE.required('p')],['p']);
  assert.equal(a.mv[0].pp,10);
  const preResidual=a.hp;
  assert.equal(await BE.replace([swap('p',1)],[]),true);
  assert.equal(a.mv[0].pp,9);
  assert.ok(bench.hp<160);
  assert.equal(a.hp,preResidual-20);
  assert.equal(await BE.replace([swap('p',0)],[]),false);
  assert.equal(B.turn,1);
});

test('fixed battle rolls and event order are independent of presentation',async()=>{
  const {createBattleEngine,battleRecorder}=require('../battle');
  async function run(paced){
    const game=battle();
    const B=structuredClone(game.B),events=[];
    let next=0;
    const random=()=>[.5,.4,.7,.8,.75][next++%5];
    const record=battleRecorder(B,events);
    const sink=paced?Object.fromEntries(Object.entries(record).map(([key,f])=>[key,async(...args)=>{
      await new Promise(resolve=>setImmediate(resolve));
      Math.random();
      f(...args);
    }])):record;
    // HUD notifications are synchronous sink writes.
    sink.hud=record.hud;
    const BE=createBattleEngine(B,sink,random);
    assert.equal(await BE.turn({t:'move',i:0},{t:'move',i:0}),true);
    return {B,events};
  }
  assert.deepEqual(await run(false),await run(true));
});

test('entry abilities and field durations are public and speed order honors Trick Room',async()=>{
  const {createBattleEngine,battleRecorder}=require('../battle');
  const {B,p,a,move}=battle();
  p.ability='drizzle';
  a.ability='intimidate';
  p.st.spe=200;a.st.spe=10;
  p.mv=[move('splash')];a.mv=[move('scratch')];
  const events=[];
  const BE=createBattleEngine(B,battleRecorder(B,events),()=>.6);
  await BE.start();
  assert.equal(p.stg.atk,-1);
  assert.equal(B.field.weather.left,5);
  assert.ok(events.some(([kind,line])=>kind==='say'&&line.includes('Llovizna')));
  await BE.setField('trick-room');
  events.length=0;
  await BE.turn({t:'move',i:0},{t:'move',i:0});
  assert.match(events.find(([kind])=>kind==='say')[1],/scratch/);
  for(let i=0;i<4;i++)await BE.endTurn();
  assert.deepEqual(B.field,{});
});

test('client metadata cannot set the order of voluntary switches',async()=>{
  const {BE,B,p,a,events,random}=battle();
  random(.6);
  p.st.spe=200;a.st.spe=30;
  B.p.team.push({...structuredClone(p),name:'Reserva rápida'});
  B.a.team.push({...structuredClone(a),name:'Reserva lenta'});
  await BE.turn({...swap('p',1),pr:-100},{...swap('a',1),pr:999});
  assert.match(events.find(([kind])=>kind==='say')[1],/Jugador se retiró/);
  assert.equal(B.p.i,1);
  assert.equal(B.a.i,1);
});
