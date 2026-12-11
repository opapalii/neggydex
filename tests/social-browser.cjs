const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');
const {setup,password}=require('./helpers/ranked-fixture.cjs');

async function openPage(browser,root,{width,theme,path='',seedDex=true}={}){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(13_000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(!url.pathname.startsWith('/api/trainer/'))return route.abort();
    const headers=await request.allHeaders();
    const cors={'access-control-allow-origin':root,'access-control-allow-headers':'authorization,content-type',
      'access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const response=await fetch(root+url.pathname+url.search,{method:request.method(),headers:{
      origin:root,'x-forwarded-proto':'https',...(headers.authorization?{authorization:headers.authorization}:{}),
      ...(headers['content-type']?{'content-type':headers['content-type']}:{})},body:request.postData()??undefined});
    return route.fulfill({status:response.status,headers:cors,body:await response.text(),contentType:'application/json'});
  });
  if(seedDex)await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
    n:Array.from({length:1025},(_,i)=>'pokemon'+(i+1)),ty:Array.from({length:1025},()=>['normal'])})));
  await page.goto(root+'/'+path,{waitUntil:'domcontentloaded'});
  await page.evaluate(theme=>appearancePref('appearance',theme),theme);
  return {page,errors};
}

async function login(page,username,alias,share=false){
  await page.locator('#b-trainer').click();
  await page.locator('#trainer-login-name').fill(username);
  await page.locator('#trainer-login-password').fill(password);
  await page.getByRole('button',{name:'Entrar en mi cuenta',exact:true}).click();
  await page.locator('#trainer-profile').waitFor();
  await page.locator('#b-social').click();
  await page.getByRole('button',{name:'Activar mi código'}).click();
  await page.getByLabel('Tu código de amistad').waitFor();
  await page.getByText('Perfil y privacidad',{exact:true}).click();
  await page.getByLabel('Alias de la Liga').fill(alias);
  await page.getByLabel('Mostrar si estoy en Online a mis amigos').check();
  if(share){
    await page.getByLabel('Publicar mi perfil mediante enlace').check();
    await page.getByLabel('Paleta',{exact:true}).selectOption('noche');
  }
  await page.getByRole('button',{name:'Guardar privacidad'}).click();
  await page.getByText('Privacidad guardada.',{exact:true}).waitFor();
  return page.getByLabel('Tu código de amistad').inputValue();
}

test('Trainer League social connects friends, exposes an opted-in card and opens a battle lobby',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const {root,request,trainers}=await setup(t,{serve,origin:req=>'http://'+req.headers.host});
  const [left,right]=await Promise.all([
    openPage(browser,root,{width:1440,theme:'dark'}),openPage(browser,root,{width:390,theme:'light'})
  ]);
  const [a,b]=[left.page,right.page];
  const [,bCode]=await Promise.all([login(a,'costa','Costa Azul'),login(b,'sierra','Sierra Luz',true)]);
  assert.ok(await a.getByRole('button',{name:'Copiar enlace al perfil'}).isHidden());
  await b.getByRole('button',{name:'Copiar enlace al perfil'}).waitFor();
  const guest=await openPage(browser,root,{width:390,theme:'dark',path:'#/social/'+bCode,seedDex:false});
  await guest.page.getByRole('heading',{name:'Sierra Luz'}).waitFor();
  assert.ok(await guest.page.locator('#social-data').isHidden());
  await a.getByLabel('Código de tu amigo').fill(bCode);
  await a.getByRole('button',{name:'Enviar solicitud'}).click();
  await a.getByText('Solicitud enviada.',{exact:true}).waitFor();
  await b.getByRole('button',{name:'Ranked',exact:true}).click();
  await b.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  const badge=b.getByRole('button',{name:/Amigos · 1 solicitud pendiente/});
  await badge.click();
  await b.getByRole('button',{name:'Aceptar solicitud'}).click();
  await b.locator('#b-social[aria-label=Amigos]').waitFor();
  await b.locator('#social-friends').getByText('Costa Azul').waitFor();
  await a.getByRole('button',{name:'Actualizar',exact:true}).click();
  await a.locator('#social-friends').getByText('Desconectado',{exact:true}).waitFor();
  await a.getByRole('button',{name:'Ver perfil',exact:true}).click();
  await a.getByRole('heading',{name:'Sierra Luz'}).waitFor();
  await a.getByRole('button',{name:'Mis amigos'}).click();
  for(const page of [a,b,guest.page])assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const page of [a,b])await page.getByRole('button',{name:'Conectar a Online',exact:true}).click();
  for(const page of [a,b])await page.getByText('Conectado a Online.',{exact:true}).waitFor();
  await a.getByRole('button',{name:'Actualizar',exact:true}).click();
  await a.getByRole('button',{name:'Invitar a combate'}).click();
  await b.getByRole('button',{name:/Amigos · 0 solicitudes pendientes · 1 invitación de combate/}).waitFor();
  await b.getByText('Costa Azul te invita a combatir.',{exact:true}).waitFor();
  await b.getByRole('button',{name:'Aceptar combate'}).click();
  await Promise.all([a,b].map(page=>page.getByRole('heading',{name:'Lobby',exact:true}).waitFor()));
  assert.ok([a,b].every(page=>page.url().endsWith('#/battle')));
  const {settings}=await request('social',trainers[1]).then(res=>res.json());
  assert.equal((await request('social',trainers[1],'POST',{action:'settings',privacy:{...settings,public:false}})).status,200);
  await guest.page.reload({waitUntil:'domcontentloaded'});
  await guest.page.getByText('Ese entrenador no está disponible.',{exact:true}).waitFor();
  assert.deepEqual([...left.errors,...right.errors,...guest.errors],[]);
});
