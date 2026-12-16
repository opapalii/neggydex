const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');

test('a late disconnect and a second disconnect both resume the same doubles match',async t=>{
  const {createOnlineServer}=await import('../online/server.mjs');
  const mon=id=>({
    id,name:'Prueba '+id,key:'prueba'+id,types:['normal'],lv:50,hp:160,maxHp:160,
    st:{atk:100,def:90,spa:100,spd:90,spe:100},stg:{atk:0,def:0,spa:0,spd:0,spe:0},
    mv:[{slug:'tackle',n:'Placaje',t:'normal',c:'physical',pp:10,max:10,a:100,p:40,pr:0,crit:0,st:[],tg:'selected-pokemon'}]
  });
  const server=createOnlineServer({serve,origin:req=>'http://'+req.headers.host,
    prepareTeam:async()=>[mon(1),mon(2)]}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  const pages=[],errors=[];
  for(const name of ['Río','Valle']){
    const page=await browser.newPage({viewport:{width:390,height:840},reducedMotion:'reduce'});
    pages.push(page);
    page.setDefaultTimeout(7500);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',route=>route.abort());
    await page.addInitScript(team=>{
      localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n:Array(1025).fill('prueba'),ty:Array(1025).fill(['normal'])}));
      localStorage.setItem('neggydex_battle_v1',JSON.stringify({team:[...team,...Array(4).fill(null)]}));
      localStorage.setItem('neggydex_prefs_v1',JSON.stringify({battleSpeed:'instant'}));
      window.connections=[];
      window.WebSocket=class extends WebSocket {
        constructor(...args){super(...args);connections.push(this)}
      };
    },[mon(1),mon(2)]);
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
    await page.locator('#t-battle').click();
    await page.locator('#bt-mode-pvp').click();
    await page.locator('#bt-format').selectOption('doubles');
    await page.locator('#bt-go').click();
    await page.locator('#lan-transport').selectOption('online');
    await page.locator('#lan-name').fill(name);
    await page.locator('#lan-online-open').click();
    await page.locator('#lan-private').waitFor();
  }
  const [host,guest]=pages;
  await host.locator('#lan-private').click();
  await host.locator('#lan-wait-note').filter({hasText:/\d{6}/}).waitFor();
  await guest.locator('#lan-code').fill((await host.locator('#lan-wait-note').textContent()).match(/\d{6}/)[0]);
  await guest.locator('#lan-code-form button').click();
  for(const page of pages)await page.getByRole('button',{name:'Marcar equipo como preparado'}).click();
  await host.getByRole('button',{name:'Iniciar partida'}).click();
  const ready=async page=>page.locator('#bt-ctl .mc').first().waitFor();
  for(const page of pages)await ready(page);
  for(let i=1;i<=2;i++){
    await guest.keyboard.press('1');
    await guest.locator('#bt-ctl .sw').first().waitFor();
    await guest.evaluate(()=>{
      const now=Date.now;
      Date.now=()=>now()+60_000;
      connections.at(-1).close();
    });
    await host.getByText('Esperando la reconexión del rival…',{exact:true}).waitFor();
    await guest.waitForFunction(count=>connections.length===count+1,i);
    for(const page of pages){
      await ready(page);
      assert.equal(await page.evaluate(()=>UI.slot),'p');
      assert.equal(await page.evaluate(()=>connections.filter(s=>s.readyState===WebSocket.OPEN).length),1);
      assert.equal(await page.locator('#b-turn').textContent(),'Turno 1');
      assert.equal(await page.locator('#bt-choice-error').textContent(),'');
    }
  }
  for(const page of pages){
    for(let i=0;i<2;i++){
      await page.keyboard.press('1');
      await page.locator('#bt-ctl .sw').first().click();
    }
  }
  for(const page of pages)await page.locator('#b-turn').filter({hasText:'Turno 2'}).waitFor();
  assert.deepEqual(errors,[]);
});
