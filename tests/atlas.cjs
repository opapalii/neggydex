const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {Dex} = require('@pkmn/sim');
const rows = require('../assets/dex-stats.json');
const national = Dex.species.all().filter(p => !p.forme && p.num > 0 && p.num <= 1025)
  .sort((a,b) => a.num-b.num);

test('el atlas reproduce las seis estadísticas de las 1025 formas base del simulador', () => {
  assert.equal(rows.length, 1025);
  assert.equal(national.length, rows.length);
  for (const {num, baseStats} of national) {
    assert.deepEqual(rows[num-1], ['hp','atk','def','spa','spd','spe'].map(key=>baseStats[key]));
  }
});

test('el visor sigue la selección, filtra defensas, reintenta estadísticas y se usa con teclado', async t => {
  const server = createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  let attempts = 0;
  await page.route('**/dex-stats.json', r=>++attempts===1?r.abort():r.continue());
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(c=>localStorage.setItem('neggydex_base_v1',JSON.stringify(c)),{
    t:Date.now(), n:national.map(p=>p.id), ty:national.map(p=>p.types.map(t=>t.toLowerCase()))
  });
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await page.getByText('Reintentar estadísticas').click();
  await page.locator('#atlas-stats strong').first().waitFor();
  await page.locator('#atlas-next').click();
  await page.locator('#atlas-prev').click();
  await page.locator('#daily .atlas-missing').waitFor();
  const search = page.locator('#q');
  await search.fill('kanto');
  await page.locator('#daily .dn').filter({hasText:'bulbasaur'}).waitFor();
  await page.locator('#atlas-next').press('Enter');
  assert.match(await page.locator('#daily').textContent(),/ivysaur/i);
  assert.equal(await page.locator('#atlas-stats strong').last().textContent(),'405');
  await page.locator('.dex-filters summary').click();
  await page.selectOption('#dex-effect','double');
  await page.selectOption('#dex-attack','rock');
  assert.deepEqual(await page.evaluate(()=>list.map(p=>p.id)),[6,12,123,144,146]);
  await page.selectOption('#dex-stat','5');
  await page.fill('#dex-min','100');
  assert.deepEqual(await page.evaluate(()=>list.map(p=>p.id)),[123,6]);
  assert.match(await page.locator('#grid .card-more').first().textContent(),/Velocidad 105 \/ Roca ×4/);
  await page.selectOption('#dex-effect','immune');
  await page.selectOption('#dex-attack','ground');
  assert.ok(await page.evaluate(()=>list.some(p=>p.id===6)&&list.every(p=>p.types.includes('flying'))));
  await page.selectOption('#dex-stat','0');
  await page.fill('#dex-min','255');
  assert.equal(await page.locator('#daily').isDisabled(),true);
  await page.locator('#apply-dex').click();
  await page.locator('#clear-filters').click();
  assert.equal(await page.locator('#sortSel').inputValue(),'id');
  await page.locator('#atlas-fav').click();
  await page.getByText(/Marca una estrella/).waitFor();
  await page.locator('#atlas-fav').click();
  await page.locator('.card .fav').first().click();
  assert.equal(await page.locator('#atlas-fav strong').textContent(),'1');
  await search.fill('#0006');
  await search.press('Enter');
  await page.locator('#mh-name').filter({hasText:/charizard/i}).waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await search.evaluate(el=>document.activeElement===el));
  const displayName='Charizard "X" & <Forma>';
  await page.evaluate(name=>{all[5].es=name;openModal(6)},displayName);
  assert.equal(await page.locator('#mh-name').textContent(),displayName);
  assert.equal(await page.locator('#spr').getAttribute('alt'),displayName);
  await page.keyboard.press('Escape');
  for (const width of [320,390,768,860,1101,1440]) {
    await page.setViewportSize({width,height:900});
    for (const open of [false,true]) {
      await page.locator('.dex-filters').evaluate((el,open)=>el.open=open,open);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
  }
  assert.deepEqual(errors,[]);
});
