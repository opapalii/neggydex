const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {WebSocket}=require('ws');
const {once}=require('node:events');
const {createServer}=require('../lan/server.cjs');

test('two isolated browsers finish an offline LAN battle and handle a dropped rival',async()=>{
  const server=createServer().listen(0,'0.0.0.0');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  const lanIP=Object.values(require('node:os').networkInterfaces()).flat().find(i=>i.family==='IPv4' && !i.internal)?.address;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  try {
    const raw=new WebSocket(url.replace('http:','ws:')+'/lan');
    await once(raw,'open');
    raw.send('{');
    const [reply]=await once(raw,'message');
    assert.match(JSON.parse(reply).message,/JSON inválido/);
    raw.close();
    const [host,guest]=await Promise.all([browser.newPage(),browser.newPage()]);
    for(const [page,name] of [[host,'Rojo'],[guest,'Azul']]) {
      await page.route('https://**/*',route=>route.abort());
      await page.goto(url);
      await page.locator('#t-battle').click();
      await page.locator('#lan-panel summary').click();
      await page.getByLabel('Nombre del jugador').fill(name);
      if(page===guest && lanIP) await page.getByLabel('IP del anfitrión').fill(lanIP);
      await page.locator(page===host?'#lan-create':'#lan-join').click();
      await page.locator('#lan-room').waitFor();
    }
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
    assert.deepEqual(await host.locator('#lan-content progress').evaluateAll(nodes=>nodes.map(n=>n.value)),
      await guest.locator('#lan-content progress').evaluateAll(nodes=>nodes.map(n=>n.value)));
    await click(host,'Volver al lobby');await start();
    await guest.close();
    await host.getByText('Victoria',{exact:true}).waitFor();
    await host.getByText('El rival se ha desconectado.').waitFor();
    await click(host,'Salir de la sesión');
    await host.getByText('Sin conexión',{exact:true}).waitFor();
  } finally {await browser.close();await new Promise(r=>server.close(r))}
});
