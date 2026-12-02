const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');

class MemoryStore {
  enabled=true;
  documents=new Map();
  key=(id,pk)=>pk+'\0'+id;
  async ready() { return true }
  async get(id,pk) { return structuredClone(this.documents.get(this.key(id,pk))||null) }
  async create(document) {
    const key=this.key(document.id,document.pk);
    if(this.documents.has(key)) throw Object.assign(Error('conflict'),{statusCode:409});
    this.documents.set(key,structuredClone(document));
    return structuredClone(document);
  }
  async replace(document) {
    const key=this.key(document.id,document.pk);
    if(!this.documents.has(key)) throw Object.assign(Error('missing'),{statusCode:404});
    this.documents.set(key,structuredClone(document));
    return structuredClone(document);
  }
  async delete(id,pk) { return this.documents.delete(this.key(id,pk)) }
  async query(spec,pk) {
    const params=Object.fromEntries((spec.parameters||[]).map(item=>[item.name,item.value]));
    let rows=[...this.documents.values()];
    if(pk!==undefined) rows=rows.filter(item=>item.pk===pk);
    if(params['@userId']) rows=rows.filter(item=>item.userId===params['@userId']);
    if(params['@type']) rows=rows.filter(item=>item.type===params['@type']);
    return structuredClone(rows);
  }
  async batch(pk,operations) {
    const changed=new Map(this.documents);
    for(const operation of operations) {
      if(operation.operationType==='Create') {
        const doc=operation.resourceBody,key=this.key(doc.id,doc.pk);
        if(doc.pk!==pk||changed.has(key)) throw Object.assign(Error('conflict'),{statusCode:409});
        changed.set(key,structuredClone(doc));
      } else if(operation.operationType==='Delete') {
        changed.delete(this.key(operation.id,pk));
      }
    }
    this.documents=changed;
    return {code:200};
  }
}

async function setup() {
  const [{createTrainerAccounts},{createTrainerApi}]=await Promise.all([
    import('../online/accounts.mjs'),import('../online/trainer-api.mjs')
  ]);
  const store=new MemoryStore();
  return {store,accounts:createTrainerAccounts({store,registrationEnabled:true}),createTrainerApi};
}

const password='campo-seguro-2026';

test('accounts are opt-in and disabled registration never creates data',async()=>{
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const store=new MemoryStore(),accounts=createTrainerAccounts({store,registrationEnabled:false});
  assert.equal(accounts.registrationEnabled,false);
  await assert.rejects(accounts.register('Entrenador',password),{statusCode:403});
  assert.equal(store.documents.size,0);
  const unavailable=createTrainerAccounts({store:{enabled:false},registrationEnabled:true});
  await assert.rejects(unavailable.register('Entrenador',password),{statusCode:503});
  await assert.rejects(unavailable.login('Entrenador',password),{statusCode:503});
});

test('registration, login and opaque persisted sessions use scrypt without enumeration',async()=>{
  const {store,accounts}=await setup();
  const created=await accounts.register('Rojo',password);
  assert.equal(created.account.username,'rojo');
  assert.notEqual(created.account.passwordHash,password);
  assert.equal(created.account.passwordAlgorithm,'scrypt');
  assert.equal(created.session.token.length,43);
  const sessionDocs=[...store.documents.values()].filter(item=>item.type==='session');
  assert.equal(sessionDocs.length,1);
  assert.equal(sessionDocs[0].tokenHash,undefined);
  assert.equal(sessionDocs[0].id.length,64);
  const loggedIn=await accounts.login('ROJO',password);
  assert.notEqual(loggedIn.session.token,created.session.token);
  assert.equal((await accounts.authenticate(loggedIn.session.token)).account.username,'rojo');
  const unknown=await accounts.login('Azul',password).catch(error=>error);
  const wrong=await accounts.login('Rojo','incorrecta-incorrecta').catch(error=>error);
  assert.equal(unknown.statusCode,401);
  assert.equal(wrong.statusCode,401);
  assert.equal(unknown.message,wrong.message);
  await assert.rejects(accounts.register('rojo','otra-contraseña-segura'),{statusCode:409});
});

test('sessions expire, password changes revoke older tokens, and replacement token works',async()=>{
  const {store}=await setup();
  let time=1000;
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const accounts=createTrainerAccounts({store,now:()=>time,sessionMs:60000,registrationEnabled:true});
  const first=await accounts.register('Verde',password);
  const second=await accounts.login('verde',password);
  const updated=await accounts.changePassword(first.session.token,password,'nueva-clave-segura-2026');
  await assert.rejects(accounts.authenticate(first.session.token),{statusCode:401});
  await assert.rejects(accounts.authenticate(second.session.token),{statusCode:401});
  assert.equal((await accounts.authenticate(updated.session.token)).account.username,'verde');
  await assert.rejects(accounts.login('verde',password),{statusCode:401});
  const replacement=await accounts.login('verde','nueva-clave-segura-2026');
  time=replacement.session.expiresAt;
  await assert.rejects(accounts.authenticate(replacement.session.token),{statusCode:401});
});

test('account deletion removes its sessions, profile, teams and username claim',async()=>{
  const {store,accounts}=await setup();
  const created=await accounts.register('Azul',password);
  const second=await accounts.login('azul',password);
  await store.create({id:'team-1',pk:created.account.userId,type:'team',userId:created.account.userId});
  assert.equal(await accounts.deleteAccount(created.session.token),true);
  assert.equal(await accounts.isUsernameReserved('azul'),false);
  assert.equal(store.documents.size,0);
  await assert.rejects(accounts.authenticate(second.session.token),{statusCode:401});
});

test('account API restricts CORS and exposes opt-in status without issuing cookies',async t=>{
  const {accounts,createTrainerApi}=await setup();
  const server=createServer(createTrainerApi({accounts,requireHttps:false})).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const allowed=await fetch(root+'/api/trainer/auth/status',{headers:{Origin:'https://neggy.dev'}});
  assert.equal(allowed.status,200);
  assert.equal(allowed.headers.get('access-control-allow-origin'),'https://neggy.dev');
  assert.equal(allowed.headers.get('set-cookie'),null);
  const denied=await fetch(root+'/api/trainer/auth/status',{headers:{Origin:'https://other.example'}});
  assert.equal(denied.status,403);
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  const preflight=await fetch(root+'/api/trainer/auth/login',{
    method:'OPTIONS',headers:{Origin:'https://neggy.dev','Access-Control-Request-Headers':'authorization,content-type'}
  });
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-credentials'),null);
});

test('HTTP account routes register, authenticate, revoke, change password and delete',async t=>{
  const {accounts,createTrainerApi}=await setup();
  const server=createServer(createTrainerApi({accounts,requireHttps:false})).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const request=(path,method='GET',token,body)=>fetch(root+path,{
    method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),Origin:'https://neggy.dev'},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  let response=await request('/api/trainer/auth/register','POST',null,{username:'Online',password});
  assert.equal(response.status,201);
  assert.equal(response.headers.get('set-cookie'),null);
  let {token}=await response.json();
  response=await request('/api/trainer/auth/me','GET',token);
  const identity=await response.json();
  assert.equal(identity.username,'online');
  assert.ok(Number.isInteger(identity.createdAt));
  response=await request('/api/trainer/auth/logout','POST',token);
  assert.equal(response.status,200);
  assert.equal((await response.json()).ok,true);
  assert.equal((await request('/api/trainer/auth/me','GET',token)).status,401);
  response=await request('/api/trainer/auth/login','POST',null,{username:'online',password});
  assert.equal(response.status,200);
  token=(await response.json()).token;
  response=await request('/api/trainer/auth/password','POST',token,{
    currentPassword:password,newPassword:'nueva-clave-segura-2026'
  });
  assert.equal(response.status,200);
  const changed=await response.json();
  assert.equal((await request('/api/trainer/auth/me','GET',token)).status,401);
  assert.equal((await request('/api/trainer/auth/me','GET',changed.token)).status,200);
  response=await request('/api/trainer/auth/account','DELETE',changed.token);
  assert.equal(response.status,200);
  assert.equal(await accounts.isUsernameReserved('online'),false);
  assert.equal((await request('/api/trainer/auth/login','POST',null,{
    username:'online',password:'nueva-clave-segura-2026'
  })).status,401);
});

test('HTTP account API rejects insecure requests and throttles repeated logins',async t=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const {TrainerError}=await import('../online/trainer-errors.mjs');
  const accounts={
    available:true,registrationEnabled:false,
    login:async()=>{throw new TrainerError(401,'Usuario o contraseña incorrectos.')}
  };
  const server=createServer(createTrainerApi({accounts})).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const insecure=await fetch(root+'/api/trainer/auth/status',{headers:{Origin:'https://neggy.dev'}});
  assert.equal(insecure.status,426);
  const headers={Origin:'https://neggy.dev','X-Forwarded-Proto':'https','Content-Type':'application/json'};
  for(let i=0;i<10;i++) {
    const response=await fetch(root+'/api/trainer/auth/login',{method:'POST',headers,body:'{"username":"bad","password":"bad"}'});
    assert.equal(response.status,401);
  }
  const limited=await fetch(root+'/api/trainer/auth/login',{method:'POST',headers,body:'{"username":"bad","password":"bad"}'});
  assert.equal(limited.status,429);
});

test('online server gates trainer routes on configuration and store readiness',async t=>{
  const {createOnlineServer}=await import('../online/server.mjs');
  const store=new MemoryStore();
  for(const enabled of [false,true]) {
    const server=createOnlineServer({trainerEnabled:enabled,trainerStore:store}).listen(0,'127.0.0.1');
    t.after(()=>server.close());
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const headers={'X-Forwarded-Proto':'https',Origin:'https://neggy.dev'};
    const status=()=>fetch(base+'/api/trainer/auth/status',{headers});
    assert.equal((await fetch(base+'/health')).status,200);
    if(!enabled){assert.equal((await status()).status,404);continue}
    store.ready=async()=>{throw Error('offline')};
    assert.equal((await status()).status,503);
    store.ready=async()=>true;
    assert.deepEqual(await (await status()).json(),{available:true,registrationEnabled:false});
  }
});

test('card appearance survives login and only updates the authenticated profile',async()=>{
  const {accounts,store}=await setup();
  const first=await accounts.register('Bruma',password),second=await accounts.register('Olas',password);
  const card={displayName:'Mar Azul',avatarPokemon:7,cardTheme:'coral'};
  await accounts.saveCard(first.session.token,{...card,userId:second.account.userId,experience:999});
  const fresh=await accounts.login('Bruma',password);
  assert.equal(fresh.profile.displayName,'Mar Azul');
  assert.equal(fresh.profile.avatarPokemon,7);
  assert.equal(fresh.profile.cardTheme,'coral');
  assert.equal(fresh.stats.experience,0);
  assert.equal((await store.get('profile',second.account.userId)).displayName,'olas');
  await assert.rejects(accounts.saveCard(null,card),{statusCode:401});
  await assert.rejects(accounts.saveCard(first.session.token,{...card,avatarPokemon:0}),{statusCode:400});
});

test('trainer can sign in, customize the card and reopen it in a new session',async t=>{
  const {chromium}=require('playwright');
  const {createOnlineServer}=await import('../online/server.mjs');
  const {store,accounts}=await setup();
  await accounts.register('Bruma',password);
  const server=createOnlineServer({trainerEnabled:true,trainerStore:store,serve:require('../lan/assets.cjs')}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({reducedMotion:'reduce'});
  await page.route('https://**/*',async route=>{
    const url=new URL(route.request().url());
    if(!url.pathname.startsWith('/api/trainer/'))return route.abort();
    const response=await route.fetch({url:base+url.pathname,headers:{...route.request().headers(),Origin:'https://neggy.dev','X-Forwarded-Proto':'https'}});
    await route.fulfill({response,headers:{...response.headers(),'Access-Control-Allow-Origin':base}});
  });
  await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n:Array(1025).fill('pikachu'),ty:Array(1025).fill(['electric'])})));
  await page.goto(base);
  await page.locator('#b-trainer').click();
  async function login(){
    await page.locator('#trainer-login-name').fill('Bruma');
    await page.locator('#trainer-login-password').fill(password);
    await page.getByRole('button',{name:'Entrar en mi cuenta'}).click();
    await page.locator('#trainer-card').waitFor();
  }
  await login();
  await page.getByLabel('Nombre en la tarjeta').fill('Marea');
  await page.getByLabel(/Pokémon de la tarjeta/).fill('7');
  await page.getByLabel(/Pokémon de la tarjeta/).press('Enter');
  await page.getByLabel('Diseño regional').selectOption('Sinnoh');
  assert.equal(await page.locator('#trainer-card').getAttribute('data-region'),'Sinnoh');
  await page.getByLabel('Color',{exact:true}).selectOption('coral');
  await page.getByRole('button',{name:'Guardar tarjeta'}).click();
  await page.getByText('Tarjeta guardada.').waitFor();
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await login();
  assert.equal(await page.locator('#trainer-name').textContent(),'Marea');
  assert.equal(await page.locator('#trainer-card').getAttribute('data-theme'),'coral');
  assert.equal(await page.locator('#trainer-card').getAttribute('data-region'),'Sinnoh');
  assert.match(await page.locator('#trainer-sprite').getAttribute('src'),/\/7\.png$/);
});
