const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {once}=require('node:events');
const engine=require('../battle.js');
const world=import('../assets/bruma-world.mjs');

test('Bruma bloquea casas, agua y personajes y descarta guardados incoherentes',async()=>{
  const {start,step,walkable,recover}=await world;
  const s=start('junco');
  assert.equal(walkable(4,4),false);
  assert.equal(walkable(12,6),false);
  assert.equal(walkable(12,7),true);
  assert.ok(step(s,'right'));
  assert.equal(step(s,'up'),false);
  assert.deepEqual(recover(JSON.stringify(s)),s);
  for(const bad of [{x:12,y:5},{lit:true},{sol:true},{team:[]},{team:[{key:'junco',hp:0}]},{herbs:-1}]){
    assert.throws(()=>recover(JSON.stringify({...s,...bad})));
  }
});

test('El motor de práctica resuelve capturas, relevos, derrotas y regreso al puerto',async()=>{
  const {start,duel,people,rest,heal,recover}=await world;
  const game=start('nacar'),rng=()=>.5;
  const battle=duel(game,'copo',null,engine,rng);
  assert.equal(battle.capture(),false);
  for(let i=0;i<2;i++)assert.ok(await battle.act('move',0));
  assert.ok(battle.capture());
  assert.equal(battle.capture(),false);
  battle.finish();
  assert.equal(game.team[1].hp,18);
  assert.ok(heal(game,1));
  assert.equal(game.herbs,1);
  game.team.forEach(m=>m.hp=1);
  game.x=17;
  const rival=duel(game,'motita',people[1],engine,rng);
  assert.ok(await rival.act('move',0));
  assert.equal(rival.capture(),false);
  assert.ok(await rival.act('switch',1));
  assert.ok(await rival.act('move',0));
  assert.equal(rival.state.over,'a');
  rival.finish();
  assert.equal(game.x,4);
  assert.equal(game.teo,false);
  assert.ok(game.team.every(m=>m.hp===40));
  rest(game);
  assert.deepEqual(recover(JSON.stringify(game)),game);
});

test('Isla Bruma en Chromium sin PokeAPI: del primer compañero al faro y recarga',async t=>{
  const server=createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1366,height:920},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('https://**/*',r=>r.abort());
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await page.locator('#t-games').click();
  await page.locator('#bruma-open').click();
  const click=name=>page.locator('#v-adventure').getByRole('button',{name}).click();
  const shot=async label=>{
    if(process.env.BRUMA_CAPTURE_DIR)await page.screenshot({path:process.env.BRUMA_CAPTURE_DIR+'/'+label+'.png'});
  };
  const walk=async(key,count=1)=>{for(let i=0;i<count;i++)await page.keyboard.press(key)};
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('neggydex_bruma_v1')));
  await page.getByRole('button',{name:/Nácar/}).waitFor();
  await shot('bruma-inicio');
  await click(/Nácar/);
  await page.evaluate(()=>{Math.random=()=>.5});
  await click('Derecha');
  await page.keyboard.press('e');
  await click('Descansar');
  await shot('bruma-puerto');
  await walk('ArrowRight',9);
  await walk('ArrowUp');
  await click('Rastrear');
  await click(/Toque/);await click(/Toque/);
  await shot('bruma-duelo');
  await click('Usar sello');
  assert.equal((await state()).team.length,2);
  await walk('ArrowDown');await walk('d',3);
  assert.equal((await state()).x,17);
  await click('Teo');await click('Aceptar duelo');
  for(let i=0;i<4;i++)await click(/Oleaje/);
  assert.equal((await state()).teo,true);
  await click('Curar a Nácar');await click('Curar a Nácar');
  await walk('d',10);
  await click('Sol');await click('Aceptar duelo');
  for(let i=0;i<2;i++)await click(/Oleaje/);
  await walk('a');await walk('w',2);await walk('d');
  await click('Faro');await click('Encender el faro');
  assert.equal((await state()).lit,true);
  await page.reload();
  await page.getByText('Faro encendido',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('neggydex_teams_v1')),null);
  for(const width of [320,390,768,1366]){
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(()=>document.querySelector('#br-map').width===(document.querySelector('#br-map').clientWidth<540?208:304));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Ancho '+width);
    await shot('bruma-faro-'+width);
  }
  await click('Nueva partida');await click(/^Volver$/);
  assert.ok((await state()).lit);
  await click('Volver a juegos');
  await walk('ArrowUp');
  assert.equal((await state()).y,5);
  assert.deepEqual(errors,[]);
});
