const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {chromium}=require('playwright');

const side=(species,options={})=>({
  set:{species},level:50,nature:'Serious',evs:{},ivs:{},ability:'No Ability',item:'',
  stage:0,percent:100,...options
});

// Advance a real simulator turn independently of the calculator's damage preview.
function play(sim,input,roll) {
  const {gen,doubles,a,d,moveId,terrain,weather}=input;
  const team=(s,move)=>{
    const entries=[{...s,...s.set,moves:[move]}];
    if(doubles) entries.push({species:'Mew',moves:['splash'],ability:'No Ability',level:50});
    return entries;
  };
  const b=new sim.Battle({
    formatid:'gen'+gen+(doubles?'doubles':'')+'customgame',seed:[1,2,3,4],
    p1:{name:'A',team:team(a,moveId)},p2:{name:'D',team:team(d,d.item?'tackle':'splash')}
  });
  try {
    for(const id of ['p1','p2']) b.choose(id,doubles?'team 12':'team 1');
    const attacker=b.p1.active[0],defender=b.p2.active[0];
    const physical=b.dex.moves.get(moveId).category==='Physical';
    attacker.boosts[physical?'atk':'spa']=a.stage;
    defender.boosts[physical?'def':'spd']=d.stage;
    if(a.status) attacker.setStatus(a.status);
    if(terrain) b.field.setTerrain(terrain,attacker);
    if(weather) b.field.setWeather(weather,attacker);
    const before=defender.hp;
    b.randomizer=value=>Math.floor(value*roll/100);
    for(const id of ['p1','p2']) b.choose(id,doubles?'move 1, move 1':'move 1');
    assert.equal(b.turn,2);
    assert.ok(!b.log.some(line=>line.startsWith('|-crit|')));
    return before-defender.hp;
  } finally {b.destroy()}
}

test('standard hits match each of sixteen rolls from actual USUM and SV simulator turns',async()=>{
  const {calculateHit}=await import('../assets/calc-lab.mjs');
  const sim=await import('@pkmn/sim');
  const electric={a:side('Pikachu',{nature:'Modest',evs:{spa:252},ivs:{spa:24},item:'Life Orb'}),
    d:side('Blissey',{item:'Assault Vest'}),moveId:'thunderbolt',terrain:'electricterrain'};
  for(const input of [
    {...electric,gen:7}, {...electric,gen:9},
    {gen:9,a:side('Vaporeon'),d:side('Blissey'),weather:'raindance',moveId:'surf',doubles:true,spread:true},
    {gen:9,a:side('Ursaring',{ability:'Guts',status:'brn',stage:-1}),d:side('Dragonite',{ability:'Multiscale',stage:1}),moveId:'tackle'}
  ]) {
    const {rolls}=calculateHit(sim,input);
    assert.deepEqual(rolls,Array.from({length:16},(_,i)=>play(sim,input,85+i)));
  }
  assert.notDeepEqual(calculateHit(sim,{...electric,gen:7}).rolls,calculateHit(sim,{...electric,gen:9}).rolls);
});

test('immunity, critical stages and unsupported scenarios remain explicit',async()=>{
  const {calculateHit}=await import('../assets/calc-lab.mjs');
  const sim=await import('@pkmn/sim');
  const input={gen:9,a:side('Pikachu'),d:side('Diglett'),moveId:'thunderbolt'};
  assert.deepEqual(calculateHit(sim,input).rolls,Array(16).fill(0));
  const crit={...input,moveId:'tackle',crit:true};
  assert.deepEqual(calculateHit(sim,crit).rolls,calculateHit(sim,{...crit,a:side('Pikachu',{stage:-4}),d:side('Diglett',{stage:3})}).rolls);
  assert.throws(()=>calculateHit(sim,{...input,moveId:'doublekick'}),/especiales/);
  assert.throws(()=>calculateHit(sim,{...input,d:side('Diglett',{remaining:999})}),/superan/);
  assert.throws(()=>calculateHit(sim,{...input,gen:7,a:side('Gholdengo')}),/generación/);
});

test('saved sets, comparison history, generation switch and account separation over HTTP',async t=>{
  const server=createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(()=>{
    const n=Array.from({length:1025},(_,i)=>i===24?'pikachu':i===6?'squirtle':'pokemon'+(i+1));
    localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n,ty:n.map(()=>['normal'])}));
    const m=[{id:25,level:50,nature:'Modest',evs:{spa:252},ivs:{spa:24},item:'Life Orb',ability:'Static',
      mv:[{n:'Rayo',slug:'thunderbolt',t:'electric',c:'special'},{n:'Placaje',slug:'tackle',t:'normal',c:'physical'}]},
      {id:7,mv:[{n:'Placaje',slug:'tackle',t:'normal',c:'physical'}]},null,null,null,null];
    localStorage.setItem('neggydex_teams_v1',JSON.stringify({teams:[{id:'one',name:'Equipo local',m}]}));
  });
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#t-calc').click();
  await page.locator('#a-team').selectOption({index:1});
  await page.locator('#calc-moves button').first().waitFor();
  await page.locator('#d-team').selectOption({index:2});
  await page.locator('#d-pick .calc-species').waitFor();
  await page.locator('#calc-moves button').first().click();
  assert.equal(await page.locator('#a-stat').inputValue(),'107');
  assert.equal(await page.locator('#a-item').inputValue(),'lifeorb');
  assert.match(await page.locator('#a-info').innerText(),/Static/);
  await page.locator('#v-calc summary').last().click();
  await page.locator('#calc-terrain').selectOption('electricterrain');
  const range=await page.locator('#res .big').innerText();
  await page.locator('#calc-gen').selectOption('7');
  assert.notEqual(await page.locator('#res .big').innerText(),range);
  await page.locator('#calc-save').click();
  await page.locator('#calc-moves button').last().press('Enter');
  await page.locator('#calc-save').click();
  assert.equal(await page.locator('#calc-history li').count(),2);
  for(const width of [1440,768,375]) {
    await page.setViewportSize({width,height:960});
    await page.evaluate(theme=>appearancePref('appearance',theme),width===768?'light':'dark');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.CALC_SCREENSHOTS){
      await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({path:process.env.CALC_SCREENSHOTS+'/calc-'+width+'.png',fullPage:true});
    }
  }
  await page.reload();
  await page.locator('#t-calc').click();
  assert.equal(await page.locator('#calc-history li').count(),2);
  await page.evaluate(()=>{trainerCloud={};refreshBattleImports()});
  assert.equal(await page.locator('#calc-history li').count(),0);
  await page.locator('#mv-pow').fill('87');
  await page.locator('#calc-save').click();
  await page.evaluate(()=>{trainerCloud=null;refreshBattleImports()});
  assert.equal(await page.locator('#calc-history li').count(),2);
  await page.locator('#calc-clear').click();
  assert.equal(await page.locator('#calc-history li').count(),0);
  assert.deepEqual(errors,[]);
});
