const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {basename,join}=require('node:path');
const {existsSync,mkdirSync}=require('node:fs');
const serve=require('../lan/assets.cjs');

const format='gen9vgc2025regi';
const dex={
  3:['venusaur',['grass','poison']],6:['charizard',['fire','flying']],
  25:['pikachu',['electric']],59:['arcanine',['fire']],
  130:['gyarados',['water','flying']],149:['dragonite',['dragon','flying']]
};
const draft=[
  [6,'heat-wave'],[25,'thunderbolt'],[130,'waterfall'],[3,'giga-drain'],[149,'dragon-claw'],[59,'flare-blitz']
].map(([id,slug])=>({id,mv:[{slug,n:slug,t:dex[id][1][0],c:'special'},{slug:'protect',n:'Protect',t:'normal',c:'status'}]}));
const args=['--no-sandbox'];
const openChromium=()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args});
async function openPage(browser,server,{width=1180,theme='dark',online=false}={}){
  const page=await browser.newPage({viewport:{width,height:width<500?1160:1000}});
  page.setDefaultTimeout(16000);
  await page.route('https://**/*',route=>{
    const url=new URL(route.request().url()),folder=process.env.BATTLE_SPRITE_DIR;
    if(online&&/\/gen5(?:ani)?(?:-back)?\/charizard\.(gif|png)$/.test(url.pathname)){
      if(url.pathname.includes('/gen5ani-back/'))return route.fulfill({status:404});
      return route.fulfill({contentType:'image/gif',body:Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAAKAAAALAAAAAABAAEAAAIBRAAh+QQACgAAACwAAAAAAQABAAACAUwAOw==','base64')});
    }
    const sprite=folder&&join(folder,(url.pathname.includes('-back/')?'back-':'')+basename(url.pathname));
    if(sprite&&existsSync(sprite))return route.fulfill({path:sprite});
    if(url.pathname.endsWith('/api/trainer/auth/status')){
      return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{available:false,registrationEnabled:false}});
    }
    return route.abort();
  });
  await page.addInitScript(({dex,draft})=>{
    localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
      n:Array.from({length:1025},(_,i)=>dex[i+1]?.[0]||'pokemon'+(i+1)),
      ty:Array.from({length:1025},(_,i)=>dex[i+1]?.[1]||['normal'])}));
    localStorage.setItem('neggydex_battle_v1',JSON.stringify({team:draft}));
  },{dex,draft});
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
  await page.locator('#t-battle').click();
  await page.evaluate(theme=>{appearancePref('appearance',theme);PREF.battleSpeed='instant'},theme);
  await page.getByLabel('Formato',{exact:true}).selectOption(format);
  return page;
}
const preview=page=>page.locator('.competitive-roster .sw');
async function order(page,beforeConfirm){
  await preview(page).first().waitFor();
  assert.equal(await preview(page).count(),6);
  for(const i of [0,1,2,3])await preview(page).nth(i).press('Enter');
  await beforeConfirm?.();
  await page.getByRole('button',{name:'Confirmar equipo'}).press('Enter');
}
const move=(page,name)=>page.locator('#bt-ctl .mc').filter({hasText:name}).press('Enter');

test('VGC Offline in browser with team builder import, legal validation, targets and Tera',async t=>{
  const server=createServer(serve).listen(0,'127.0.0.1');
  t.after(()=>server.close());await once(server,'listening');
  const browser=await openChromium();t.after(()=>browser.close());
  const capture=process.env.COMPETITIVE_CAPTURE_DIR;
  if(capture)mkdirSync(capture,{recursive:true});
  for(const [width,theme] of capture?[[1350,'dark'],[390,'light'],[1350,'light'],[390,'dark']]:[[390,'light']]){
    const page=await openPage(browser,server,{width,theme});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    if(width===390&&theme==='light'){
      await page.locator('#t-team').click();
      await page.locator('#team-competitive summary').click();
      await page.locator('#team-comp-format').selectOption(format);
      const text='Pikachu @ Light Ball\nAbility: Static\nLevel: 50\n- Thunderbolt\n- Protect';
      await page.getByLabel('Texto de Showdown').fill(text);
      await page.getByRole('button',{name:'Importar al borrador'}).press('Enter');
      await page.getByText('Equipo importado.',{exact:false}).waitFor();
      await page.getByRole('button',{name:'Exportar borrador'}).press('Enter');
      await page.waitForFunction(()=>document.querySelector('#team-comp-status').textContent.includes('listo para copiar'));
      assert.match(await page.getByLabel('Texto de Showdown').inputValue(),/Pikachu @ Light Ball/);
      await page.locator('#t-battle').click();
    }
    await page.locator('#bt-go').click();
    const shot=async(name)=>{if(capture)await page.locator('#bt-game').screenshot({path:join(capture,width+'-'+theme+'-'+name+'.jpg'),animations:'disabled'})};
    await order(page,()=>shot('vgc'));
    await page.getByRole('button',{name:/Teracristalizar/}).waitFor();
    await shot('arena');
    await page.getByRole('button',{name:/Teracristalizar/}).press('Enter');
    await move(page,'Heat Wave');
    await move(page,'Thunderbolt');
    await page.locator('.target-marker[data-slot=a]').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#bt-log').textContent.includes('se teracristalizó'));
    await page.locator('#bt-ctl .mc,#bt-ctl .sw').first().waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:/Rendirse/}).press('Enter');
    await page.getByRole('heading',{name:'DERROTA',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  }
});

for(const mode of ['Online','LAN'])test('VGC '+mode+' with two browsers, hidden choices and a shared turn',async t=>{
  if(mode==='LAN'&&!process.env.FIREFOX_PATH){t.skip('Firefox ESR requerido para WebRTC en esta máquina');return}
  const {createOnlineServer}=await import('../online/server.mjs');
  const server=createOnlineServer({serve,origin:req=>'http://'+req.headers.host}).listen(0,'127.0.0.1');
  t.after(()=>server.close());await once(server,'listening');
  const launch=mode==='Online'?openChromium:()=>firefox.launch({channel:'moz-firefox',executablePath:process.env.FIREFOX_PATH});
  const browsers=await Promise.all([launch(),launch()]);
  t.after(()=>Promise.all(browsers.map(b=>b.close())));
  const [host,guest]=await Promise.all(browsers.map(b=>openPage(b,server,{online:mode==='Online'})));
  for(const [i,page] of [host,guest].entries()){
    await page.locator('#bt-mode-pvp').click();
    await page.locator('#bt-go').click();
    await page.getByLabel('Alias de entrenador').fill(i?'Azul':'Rojo');
    if(mode==='Online'){
      await page.getByLabel('Conexión').selectOption('online');
      await page.getByRole('button',{name:'Conectar online'}).click();
      await page.getByRole('heading',{name:'Jugadores disponibles'}).waitFor();
    }
  }
  if(mode==='Online'){
    await host.getByRole('button',{name:'Crear sala privada'}).click();
    await host.locator('#lan-wait-note').filter({hasText:/\d{6}/}).waitFor();
    await guest.getByLabel('Código de sala').fill((await host.locator('#lan-wait-note').textContent()).match(/\d{6}/)[0]);
    await guest.getByRole('button',{name:'Entrar en sala'}).click();
  }else{
    await host.getByRole('button',{name:'Crear desafío'}).click();
    await guest.getByRole('button',{name:'Aceptar desafío'}).click();
    await host.locator('#lan-out').waitFor();
    await guest.locator('#lan-in').fill(await host.locator('#lan-out').inputValue());
    await guest.locator('#lan-apply').click();
    await guest.locator('#lan-out').waitFor();
    await host.locator('#lan-in').fill(await guest.locator('#lan-out').inputValue());
    await host.locator('#lan-apply').click();
  }
  for(const page of [host,guest])await page.getByRole('button',{name:'Marcar equipo como preparado'}).click();
  await host.getByRole('button',{name:'Iniciar partida'}).click();
  await order(host);
  await host.getByText('Esperando al rival…').waitFor();
  await order(guest);
  if(mode==='Online'){
    await guest.locator('#bt-ctl .mc').first().waitFor();
    await guest.reload({waitUntil:'domcontentloaded'});
    await guest.locator('#bt-ctl .mc').first().waitFor();
    assert.equal(await guest.locator('#b-turn').textContent(),'Turno 1');
    await guest.getByLabel('Movimiento reducido',{exact:true}).check();
    await guest.waitForFunction(()=>document.getElementById('b-sp').currentSrc.endsWith('/gen5-back/charizard.png'));
    await guest.getByLabel('Movimiento reducido',{exact:true}).uncheck();
    for(const page of [host,guest]){
      await page.getByLabel('Velocidad',{exact:true}).selectOption('fast');
      await page.waitForFunction(()=>['b-sp','b-se'].every(id=>{
        const sprite=document.getElementById(id);
        return sprite.complete&&sprite.naturalWidth>0&&sprite.currentSrc.endsWith('/gen5ani/charizard.gif');
      }));
      await page.evaluate(()=>{
        window.attackAnimations=0;
        const animate=Element.prototype.animate;
        Element.prototype.animate=function(...args){
          const animation=animate.apply(this,args);
          if(this.parentElement?.id==='b-fx')window.attackAnimations++;
          return animation;
        };
      });
    }
  }
  await move(host,'Heat Wave');
  await move(host,'Thunderbolt');
  await host.locator('.target-marker[data-slot=a]').press('Enter');
  await host.getByRole('button',{name:'Cancelar selección'}).waitFor();
  await move(guest,'Protect');
  await move(guest,'Protect');
  for(const page of [host,guest]){
    await page.locator('#b-turn').filter({hasText:'Turno 2'}).waitFor();
    assert.match(await page.locator('#bt-log').textContent(),/Heat Wave/);
    assert.equal(await page.evaluate(()=>B.a.team[0].mv.length),0);
    if(mode==='Online')assert.ok(await page.evaluate(()=>window.attackAnimations>0));
  }
  guest.once('dialog',d=>d.accept());
  await guest.getByRole('button',{name:/Rendirse/}).press('Enter');
  await host.getByRole('heading',{name:'VICTORIA',exact:true}).waitFor();
});
