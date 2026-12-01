const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
const {readFileSync}=require('node:fs');

test('two browsers exchange manual codes on a static HTTPS site and finish a LAN battle',async()=>{
  const launch=()=>process.env.FIREFOX_PATH
    ? firefox.launch({channel:'moz-firefox',executablePath:process.env.FIREFOX_PATH})
    : chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  const browsers=[];
  try {
    browsers.push(await launch());browsers.push(await launch());
    const [host,guest]=await Promise.all(browsers.map(b=>b.newPage()));
    for(const [page,name] of [[host,'Rojo'],[guest,'Azul']]) {
      await page.route('**/*',route=>{
        const url=new URL(route.request().url()), file=url.pathname.slice(1)||'index.html';
        if(url.origin!=='https://neggy.test' || !['index.html','battle.js','lan/client.js','lan/peer.mjs','lan/session.mjs','lan/teams.mjs'].includes(file)) return route.abort();
        return route.fulfill({contentType:file.endsWith('html')?'text/html':'text/javascript',body:readFileSync(file)});
      });
      await page.goto('https://neggy.test/');
      await page.getByRole('button',{name:'Multiplayer LAN',exact:true}).click();
      await page.getByLabel('Nombre del jugador').fill(name);
      await page.locator(page===host?'#lan-create':'#lan-join').click();
    }
    await guest.locator('#lan-in').fill('incorrecto');
    await guest.locator('#lan-apply').click();
    await guest.getByText(/oferta inválido/).waitFor();
    await host.locator('#lan-out').waitFor();
    const offer=await host.locator('#lan-out').inputValue();
    await guest.locator('#lan-in').fill(offer);
    await guest.locator('#lan-apply').click();
    await guest.locator('#lan-out').waitFor();
    await host.locator('#lan-in').fill(offer);
    await host.locator('#lan-apply').click();
    await host.getByText(/respuesta inválido/).waitFor();
    await host.locator('#lan-in').fill(await guest.locator('#lan-out').inputValue());
    await host.locator('#lan-apply').click();
    await host.getByText('Azul · Eligiendo equipo').waitFor();
    await guest.getByLabel('Charmander',{exact:true}).check();
    await guest.getByLabel('Bulbasaur',{exact:true}).uncheck();
    const click=(page,label)=>page.getByRole('button',{name:label,exact:true}).click();
    async function start() {
      await click(host,'Preparado');await click(guest,'Preparado');await click(host,'Iniciar partida');
      await guest.getByRole('heading',{name:'Turno 1',exact:true}).waitFor();
    }
    await start();
    for(let i=1;i<=30;i++) {
      await host.getByRole('button',{name:/Látigo Cepa/}).click();
      await host.getByText('Esperando al rival…').waitFor();
      await guest.getByRole('button',{name:/Ascuas/}).click();
      await host.waitForFunction(turn=>{
        const title=document.querySelector('#lan-content h3').textContent;
        return title!=='Turno '+turn;
      },i);
      if(await host.getByText(/^(Victoria|Derrota)$/).count()) break;
    }
    const result=await host.locator('#lan-content h3').innerText();
    assert.ok(['Victoria','Derrota'].includes(result));
    await guest.getByText(result==='Victoria'?'Derrota':'Victoria',{exact:true}).waitFor();
    const health=page=>page.locator('#lan-content .ht').allTextContents();
    assert.deepEqual((await health(host)).reverse(),await health(guest));
    await click(host,'Volver al lobby');await start();
    await guest.close();
    await host.getByText('Victoria',{exact:true}).waitFor();
    await host.locator('#lan-content').getByText('El rival se ha desconectado.').waitFor();
    await click(host,'Salir de la sesión');
    await host.getByText('Sin conexión',{exact:true}).waitFor();
  } finally {await Promise.all(browsers.map(b=>b.close()))}
});
