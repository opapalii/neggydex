const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {once} = require('node:events');

test('Índice progresivo, filtros, comparación y formas conservan especie y foco', async t => {
  const server=createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:800},reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let species=0;
  await page.route('https://**/*',route=>{
    const url=route.request().url();
    if(url.includes('/pokemon-species/')){
      species++;
      return route.fulfill({json:{varieties:[],evolution_chain:{url:'https://pokeapi.co/api/v2/evolution-chain/1/'}}});
    }
    const match=url.match(/\/pokemon\/(\d+)$/);
    if(match)return route.fulfill({json:{id:+match[1],height:7,weight:69,abilities:[],stats:[{stat:{name:'hp'},base_stat:match[1]==='1'?45:60}]}});
    return route.abort();
  });
  await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
    t:Date.now(),n:Array.from({length:1025},(_,i)=>['bulbasaur','ivysaur'][i]||'pokemon'+(i+1)),
    ty:Array.from({length:1025},(_,i)=>i<2?['grass','poison']:['grass'])
  })));
  await page.goto('http://127.0.0.1:'+server.address().port);
  const cards=page.locator('#grid .card');
  assert.equal(await cards.count(),48);
  await page.locator('#more-dex').scrollIntoViewIfNeeded();
  await cards.nth(48).waitFor();
  await page.locator('#q').fill('#0002');
  await page.waitForFunction(()=>document.querySelectorAll('#grid .card').length===1);
  assert.equal(await cards.first().getAttribute('data-id'),'2');
  await page.locator('#q').fill('gen 1 planta');
  await page.locator('.dex-filters summary').click();
  for(const name of ['grass','poison'])await page.locator('[data-type="'+name+'"].chip').click();
  assert.equal(await cards.count(),2);
  await page.selectOption('#sortSel','desc');
  await cards.first().press('Enter');
  await page.locator('#detail-tab-0').press('ArrowRight');
  assert.equal(await page.locator('#mh-name').textContent(),'ivysaur');
  assert.equal(await page.locator('#detail-tab-1').getAttribute('aria-selected'),'true');
  await page.locator('#compare-entry').click();
  await cards.last().press('Enter');
  await page.locator('#compare-entry').click();
  await page.locator('#comparison table').waitFor();
  assert.match(await page.locator('#comparison table').innerText(),/60 ↑/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#detail-tab-2').click();
  await page.getByText('Reintentar evolución').waitFor();
  assert.equal(species,2);
  assert.deepEqual(errors,[]);
});
