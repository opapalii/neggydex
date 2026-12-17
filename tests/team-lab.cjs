const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {once}=require('node:events');
const {createServer}=require('node:http');

test('team speed uses Showdown stats for IVs, EVs, natures and imported forms',async()=>{
  const lab=await import('../assets/team-lab.mjs');
  const sim=await import('@pkmn/sim');
  const rows=lab.speedRows(sim,[
    {p:{es:'Pikachu'},s:{id:25,nature:'Jolly',evs:{spe:252}}},
    {p:{es:'Raichu de Alola'},s:{id:26,species:'Raichu-Alola',nature:'Quiet',ivs:{spe:0}}},
    {p:{es:'Raichu'},s:{id:26,nature:'No válida'}}
  ]);
  assert.deepEqual(rows.map(r=>[r.name,r.fifty,r.hundred]),[
    ['Pikachu',156,306],['Raichu de Alola',103,202],['Raichu',undefined,undefined]
  ]);
  const form=await lab.formData({id:26,species:'Raichu-Alola'});
  assert.deepEqual(form.types,['electric','psychic']);
  await assert.rejects(lab.formData({id:25,species:'Raichu-Alola'}),/desconocida/);
});

test('team editor keeps typed drafts, distinguishes status moves, suggests switches and duplicates safely',async t=>{
  const server=createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const names={6:'charizard',25:'pikachu'},types={6:['fire','flying'],25:['electric']};
  await page.route('https://**/*',route=>{
    const id=+route.request().url().match(/\/api\/v2\/pokemon\/(\d+)$/)?.[1];
    if(!names[id])return route.abort();
    return route.fulfill({json:{id,name:names[id],abilities:[],moves:[{move:{name:'protect'}}],
      types:types[id].map(name=>({type:{name}})),
      stats:['hp','attack','defense','special-attack','special-defense','speed'].map(name=>({stat:{name},base_stat:70}))}});
  });
  await page.addInitScript(({names,types})=>{
    localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
      n:Array.from({length:1025},(_,i)=>names[i+1]||'pokemon'+(i+1)),
      ty:Array.from({length:1025},(_,i)=>types[i+1]||['normal'])}));
    localStorage.setItem('neggydex_fav_v1','[25]');
  },{names,types});
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await page.locator('#t-team').click();
  const shot=async label=>{if(process.env.TEAM_CAPTURE_DIR)await page.screenshot({path:process.env.TEAM_CAPTURE_DIR+'/team-'+label+'.png'})};
  await shot('empty');
  await page.locator('#sp0').focus();
  assert.match(await page.locator('#sp0-choices .opt').first().innerText(),/pikachu/i);
  await page.locator('#sp0').fill('#0025');await page.locator('#sp0').press('Enter');
  await page.locator('#slots .slot-training summary').click();
  await page.waitForFunction(()=>document.querySelector('#team-abilities-0 option[value="Static"]'));
  await page.locator('[name=nature]').fill('Jolly');
  await page.locator('[name=evs-spe]').fill('252');
  assert.match(await page.locator('#slots output').innerText(),/258/);
  await page.getByRole('button',{name:'Aplicar ajustes'}).click();
  await page.evaluate(()=>{MOVES=[
    {slug:'protect',k:'protect',n:'Protect',t:'normal',c:'status'},
    {slug:'surf',k:'surf',n:'Surf',t:'water',c:'special'}
  ]});
  await page.locator('#learn-0').check();
  await page.locator('#sm0').focus();
  assert.equal(await page.locator('#sm0-choices .opt').count(),1);
  await page.locator('#sm0').press('Enter');
  await page.getByRole('button',{name:'Ataque',exact:true}).click();
  await page.locator('#analysis .cv b').first().waitFor();
  assert.deepEqual(await page.locator('#analysis .cv b').allTextContents(),Array(18).fill('—'));
  await page.locator('#sp1').fill('charizard');await page.locator('#sp1').press('Enter');
  await page.getByRole('button',{name:'Relevos',exact:true}).click();
  const ground=page.locator('.team-relays li').filter({has:page.locator('.tb',{hasText:'Tierra'})});
  await ground.waitFor();
  assert.match(await ground.innerText(),/pikachu ×2/i);
  assert.match(await ground.innerText(),/charizard ×0/i);
  await page.getByRole('button',{name:'Estadísticas',exact:true}).click();
  await page.getByText('Velocidad antes del turno').waitFor();
  assert.match(await page.locator('#analysis').innerText(),/156/);
  await page.locator('#t-name').fill('Faros');
  await page.locator('#v-team .tbar button').click();
  await page.locator('#saved').getByRole('button',{name:'Duplicar'}).click();
  await page.reload();await page.locator('#t-team').click();
  await page.locator('#t-name').fill('Puerto');await page.locator('#v-team .tbar button').click();
  assert.deepEqual(await page.locator('#saved .tn').allTextContents(),['Puerto','Copia de Faros']);
  await page.locator('#slots .rm').first().click();await page.locator('#v-team .tbar button').click();
  assert.equal(await page.evaluate(()=>TEAMS[1].m[0].evs.spe),252);
  await page.locator('#saved .tn').last().click();
  await page.locator('#slots .sbars .sb').first().waitFor();
  for(const width of [320,390,768,1366]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(theme=>appearancePref('appearance',theme),width===390||width===768?'dark':'light');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
    await shot(width);
  }
  assert.deepEqual(errors,[]);
});
