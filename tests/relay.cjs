const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {Dex}=require('@pkmn/sim');
const relay=import('../assets/relevo.mjs');
const national=import('../assets/relevo-data.mjs');

test('Relevo · datos reales, una respuesta válida, generaciones y serie diaria estable',async()=>{
  const [{questions},{default:rows}]=await Promise.all([relay,national]);
  assert.equal(rows.length,1025);
  for(const [i,[name,stats,abilities,evos]] of rows.entries()){
    const s=Dex.species.get(name);
    assert.equal(s.num,i+1);
    assert.deepEqual(stats,['hp','atk','def','spa','spd','spe'].map(k=>s.baseStats[k]));
    assert.deepEqual(abilities,[...new Set(Object.values(s.abilities))]);
    assert.deepEqual(evos,s.evos.map(evo=>Dex.species.get(evo)).filter(e=>!e.forme&&e.num<=1025).map(e=>e.num));
  }
  const date='2026-12-17',daily=questions('daily',date);
  assert.deepEqual(daily,questions('daily',date,()=>false));
  assert.notDeepEqual(daily,questions('daily','2026-12-18'));
  assert.deepEqual(questions('stats',date,()=>false),[]);
  for(const mode of ['stats','ability','evo','daily']){
    for(let i=1;i<=12;i++){
      const deck=questions(mode,'2026-12-'+String(i).padStart(2,'0'),p=>p.id<=151);
      assert.equal(new Set(deck.map(q=>q.target.id)).size,6);
      for(const {kind,answer,target,options} of deck){
        if(mode!=='daily')assert.ok(target.id<=151);
        assert.equal(new Set(options).size,4);
        const possible=options.filter(value=>kind==='ability'?target.abilities.includes(value):
          kind==='evo'?target.evos.includes(value):target.stats.every((n,j)=>n===rows[value-1][1][j]));
        assert.deepEqual(possible,[answer]);
      }
    }
  }
});

test('Relevo en el navegador · diario, recarga, reloj, filtros, salida y récords locales',async t=>{
  const server=createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1366,height:980},reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(rows=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
    n:rows.map(r=>r[0].toLowerCase()),ty:rows.map(()=>['normal'])})),(await national).default);
  const shot=async label=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Ancho de '+label);
    if(process.env.RELAY_CAPTURE_DIR)await page.screenshot({path:join(process.env.RELAY_CAPTURE_DIR,label+'.png')});
  };
  const button=text=>page.getByRole('button',{name:text,exact:true});
  const play=async()=>{await page.locator('#t-games').click();await page.locator('#relay-daily').waitFor()};
  const daily=async()=>{await button('Reto diario').click();await page.locator('.relay h4').waitFor()};
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('neggydex_relevo_v1')));
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await play();
  await shot('relevo-1366');
  await daily();
  await shot('relevo-diario');
  await page.locator('.relay-choices button').first().press('Enter');
  assert.equal(await page.locator('.relay-choices button:disabled').count(),4);
  assert.equal((await saved()).daily.picks.length,1);
  await page.reload({waitUntil:'networkidle'});
  await play();await daily();
  assert.equal(await page.locator('.relay-bar span').innerText(),'2 / 6');
  const expected=(await relay).questions('daily',(await saved()).daily.day);
  for(let i=1;i<6;i++){
    const q=expected[i],pick=q.options.indexOf(q.answer);
    await page.locator('.relay-choices button').nth(pick).click();
    await button(i===5?'Ver resultado':'Siguiente').click();
  }
  assert.equal(await page.locator('.relay-review li').count(),6);
  assert.ok(await page.locator('.relay-review li.hit').count()>=5);
  assert.ok((await saved())['daily-best'][0].best>=5);
  await shot('relevo-resultado');
  await button('Volver a juegos').click();
  await daily();
  assert.equal(await page.locator('.relay-records li').count(),1);
  assert.equal((await saved())['daily-best'].length,1);
  await button('← Juegos').click();
  await page.setViewportSize({width:390,height:900});
  await page.evaluate(()=>appearancePref('appearance','dark'));
  await page.locator('[data-generation="0"]').click();
  await page.getByLabel('Modo experto').check();
  await shot('relevo-390');
  await page.clock.install();
  await button('Adivina por estadísticas').click();
  await page.locator('.relay-chart').waitFor();
  await shot('relevo-estadisticas-390');
  await page.locator('#t-dex').click();
  await page.clock.fastForward(18000);
  await page.locator('#t-games').click();
  assert.equal(await page.locator('.relay-choices button:enabled').count(),4);
  await page.clock.fastForward(16000);
  await page.getByText(/Tiempo agotado/).waitFor();
  await button('← Juegos').click();
  await page.getByLabel('Modo experto').uncheck();
  for(const mode of ['Habilidades','Evoluciones']){
    await button(mode).click();
    await page.locator('.relay-choices button').first().click();
    assert.equal(await page.locator('.relay-choices button.hit').count(),1);
    await button('← Juegos').click();
  }
  await page.setViewportSize({width:320,height:820});
  await button('Adivina por estadísticas').click();
  await page.locator('.relay-chart').waitFor();
  await shot('relevo-320');
  await button('← Juegos').click();
  assert.equal(await page.locator('#gm-home .gcard').count(),8);
  assert.deepEqual(errors,[]);
});
