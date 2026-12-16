const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');

const {MemoryStore}=require('./helpers/memory-store.cjs');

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
  assert.equal(sessionDocs[0].ttl,7*24*60*60);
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

const fifteenMinutes=15*60*1000;
const attempt=(accounts,username,password)=>accounts.login(username,password).then(()=>null,error=>error);

test('five consecutive failures lock the username for fifteen minutes and then expire',async()=>{
  const {store}=await setup();
  let time=1000;
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const accounts=createTrainerAccounts({store,now:()=>time,registrationEnabled:true});
  await accounts.register('Bloqueo',password);
  for(let i=0;i<5;i++) assert.equal((await attempt(accounts,'bloqueo','incorrecta-incorrecta')).statusCode,401);
  const locked=await attempt(accounts,'bloqueo',password);
  assert.equal(locked.statusCode,429);
  assert.match(locked.message,/Vuelve a intentarlo en 15 minutos/);
  time+=fifteenMinutes-1;
  assert.equal((await attempt(accounts,'bloqueo',password)).statusCode,429);
  time+=1;
  assert.equal((await accounts.login('bloqueo',password)).account.username,'bloqueo');
});

test('a successful login restarts the failure counter and an old window does not carry over',async()=>{
  const {store}=await setup();
  let time=1000;
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const accounts=createTrainerAccounts({store,now:()=>time,registrationEnabled:true});
  await accounts.register('Contador',password);
  for(let i=0;i<4;i++) await attempt(accounts,'contador','incorrecta-incorrecta');
  await accounts.login('contador',password);
  for(let i=0;i<4;i++) await attempt(accounts,'contador','incorrecta-incorrecta');
  assert.equal((await accounts.login('contador',password)).account.username,'contador');
  for(let i=0;i<5;i++) await attempt(accounts,'contador','incorrecta-incorrecta');
  assert.equal((await attempt(accounts,'contador',password)).statusCode,429);

  let other=500000;
  const stale=createTrainerAccounts({store,now:()=>other,registrationEnabled:true});
  await stale.register('Ventana',password);
  for(let i=0;i<4;i++) await attempt(stale,'ventana','incorrecta-incorrecta');
  other+=fifteenMinutes+1;
  assert.equal((await attempt(stale,'ventana','incorrecta-incorrecta')).statusCode,401);
  assert.equal((await stale.login('ventana',password)).account.username,'ventana');
});

test('the lock message is identical for an existing and a missing username',async()=>{
  const {store}=await setup();
  let time=1000;
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const accounts=createTrainerAccounts({store,now:()=>time,registrationEnabled:true});
  await accounts.register('Presente',password);
  const messages=[];
  for(const username of ['presente','ausente']) {
    for(let i=0;i<5;i++) messages.push((await attempt(accounts,username,'incorrecta-incorrecta')).message);
    messages.push((await attempt(accounts,username,password)).message);
  }
  assert.equal(messages[5],messages[11]);
  assert.equal(new Set([messages[5],messages[11]]).size,1);
  assert.match(messages[11],/Vuelve a intentarlo en 15 minutos/);
  assert.equal(messages[0],messages[6]);
  assert.equal((await attempt(accounts,'ausente',password)).statusCode,429);
});

test('the lock survives a server restart and isolates other usernames',async()=>{
  const {store}=await setup();
  let time=1000;
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const accounts=createTrainerAccounts({store,now:()=>time,registrationEnabled:true});
  await accounts.register('Aislado',password);
  await accounts.register('Vecino',password);
  for(let i=0;i<5;i++) await attempt(accounts,'aislado','incorrecta-incorrecta');
  for(let i=0;i<4;i++) assert.equal((await attempt(accounts,'vecino','incorrecta-incorrecta')).statusCode,401);
  const restarted=new MemoryStore();
  restarted.documents=new Map(structuredClone([...store.documents]));
  const after=createTrainerAccounts({store:restarted,now:()=>time,registrationEnabled:true});
  assert.equal((await attempt(after,'aislado',password)).statusCode,429);
  assert.equal((await after.login('vecino',password)).account.username,'vecino');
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
  const server=createServer(createTrainerApi({accounts,trustHttpsProxy:true})).listen(0,'127.0.0.1');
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

const submitLogin=async(api,peer,body)=>{
  const {Readable}=require('node:stream');
  const req=Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(req,{method:'POST',url:'/api/trainer/auth/login',headers:{'content-type':'application/json'},socket:{remoteAddress:peer}});
  let status,retryAfter;
  await api(req,{writeHead(code){status=code},end(){},setHeader(name,value){if(name==='Retry-After')retryAfter=value}});
  return {status,retryAfter};
};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('the login IP limit counts failures only, survives a restart and isolates addresses',async()=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const {accounts,store}=await setup();
  await accounts.register('Ipira',password);
  const api=createTrainerApi({accounts,store,requireHttps:false,trustHttpsProxy:true});
  for(let i=0;i<12;i++) assert.equal((await submitLogin(api,'192.0.2.1',{username:'ipira',password})).status,200);
  for(let i=1;i<=10;i++) {
    assert.equal((await submitLogin(api,'192.0.2.1',{username:'fallos-'+i,password:'incorrecta-incorrecta'})).status,401);
  }
  const limited=await submitLogin(api,'192.0.2.1',{username:'fallos-11',password:'incorrecta-incorrecta'});
  assert.equal(limited.status,429);
  assert.equal(limited.retryAfter,'900');
  assert.equal((await submitLogin(api,'192.0.2.2',{username:'ipira',password})).status,200);
  const restarted=new MemoryStore();
  restarted.documents=new Map(structuredClone([...store.documents]));
  const after=createTrainerApi({accounts,store:restarted,requireHttps:false,trustHttpsProxy:true});
  assert.equal((await submitLogin(after,'192.0.2.1',{username:'ipira',password})).status,429);
  assert.equal((await submitLogin(after,'192.0.2.2',{username:'ipira',password})).status,200);
});

test('the lockout says how long to wait and an unreachable store does not fail a correct login',async()=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const {accounts,store}=await setup();
  await accounts.register('Reloj',password);
  const api=createTrainerApi({accounts,store,requireHttps:false,trustHttpsProxy:true});
  for(let i=0;i<5;i++) {
    assert.equal((await submitLogin(api,'198.51.100.7',{username:'reloj',password:'incorrecta-incorrecta'})).status,401);
  }
  const blocked=await submitLogin(api,'198.51.100.7',{username:'reloj',password});
  assert.equal(blocked.status,429);
  assert.equal(blocked.retryAfter,'900');

  const rescued=await accounts.register('Rescate',password);
  await submitLogin(api,'203.0.113.9',{username:'rescate',password:'incorrecta-incorrecta'});
  const remove=store.delete.bind(store);
  store.delete=async(id,pk,...rest)=>{
    if(id==='login-attempt')throw Object.assign(Error('almacén caído'),{statusCode:503});
    return remove(id,pk,...rest);
  };
  const recovered=await submitLogin(api,'203.0.113.9',{username:'rescate',password});
  assert.equal(recovered.status,200);
  assert.ok(rescued.account.userId);
  store.delete=remove;
  assert.equal([...store.documents.values()].filter(doc=>doc.id==='login-attempt').length,2);
  assert.equal([...store.documents.values()].filter(doc=>doc.id==='login-ip-attempt').length,2);
});

test('password work is capped per address before the global cap',async()=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  let started=0,release;
  const gate=new Promise(resolve=>{release=resolve});
  const accounts={available:true,registrationEnabled:false,
    async login(){started++;await gate;return {session:{token:'x'}}}};
  const api=createTrainerApi({accounts,requireHttps:false});
  const peer='192.0.2.40';
  const running=[submitLogin(api,peer,{username:'alguien',password}),submitLogin(api,peer,{username:'alguien',password})];
  await tick();
  const third=await submitLogin(api,peer,{username:'alguien',password});
  assert.equal(third.status,429);
  assert.equal(third.retryAfter,'30');
  assert.equal(started,2);
  release();
  assert.deepEqual((await Promise.all(running)).map(result=>result.status),[200,200]);
  assert.equal((await submitLogin(api,peer,{username:'alguien',password})).status,200);
});

test('online server gates trainer routes on configuration and store readiness',async t=>{
  const {createOnlineServer}=await import('../online/server.mjs');
  const store=new MemoryStore();
  for(const enabled of [false,true]) {
    const server=createOnlineServer({trustHttpsProxy:true,trainerEnabled:enabled,trainerStore:store}).listen(0,'127.0.0.1');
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
  const saved=await accounts.saveCard(first.session.token,{...card,userId:second.account.userId,experience:999});
  assert.equal(saved.version,1);
  await assert.rejects(accounts.saveCard(first.session.token,{...card,version:0,displayName:'Anterior'}),{statusCode:409});
  const fresh=await accounts.login('Bruma',password);
  assert.equal(fresh.profile.displayName,'Mar Azul');
  assert.equal(fresh.profile.avatarPokemon,7);
  assert.equal(fresh.profile.cardTheme,'coral');
  assert.equal(fresh.stats.experience,0);
  assert.equal((await store.get('profile',second.account.userId)).displayName,'olas');
  await store.delete('profile',second.account.userId);
  assert.equal((await accounts.saveCard(second.session.token,card)).version,1);
  assert.equal((await store.get('profile',second.account.userId)).displayName,card.displayName);
  await assert.rejects(accounts.saveCard(null,card),{statusCode:401});
  await assert.rejects(accounts.saveCard(first.session.token,{...card,avatarPokemon:0}),{statusCode:400});
});

test('trainer can sign in, customize the card and reopen it in a new session',async t=>{
  const {chromium}=require('playwright');
  const {createOnlineServer}=await import('../online/server.mjs');
  const {store,accounts}=await setup();
  await accounts.register('Bruma',password);
  const server=createOnlineServer({trustHttpsProxy:true,trainerEnabled:true,trainerStore:store,serve:require('../lan/assets.cjs')}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({reducedMotion:'reduce'});
  await page.route('https://**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='raw.githubusercontent.com' && url.pathname.endsWith('.png'))return route.fulfill({path:require('node:path').join(__dirname,'../prototipos/pokedex/sprites/7.png'),headers:{'Access-Control-Allow-Origin':'*','Content-Type':'image/png'}});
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
  await page.locator('#card-edit').click();
  await page.getByLabel('Nombre en la tarjeta').fill('Descartar');
  await page.locator('#card-cancel').click();
  assert.equal(await page.locator('#trainer-name').textContent(),'bruma');
  await page.locator('#card-edit').click();
  await page.getByLabel('Nombre en la tarjeta').fill('Marea');
  await page.getByLabel(/Pokémon de la tarjeta/).fill('7');
  await page.getByLabel(/Pokémon de la tarjeta/).press('Enter');
  await page.getByLabel('Región de origen').selectOption('Sinnoh');
  assert.equal(await page.getByLabel('Región de origen').inputValue(),'Sinnoh');
  await page.getByLabel('Paleta base').selectOption('coral');
  await page.locator('#league-options summary').filter({hasText:'Composición'}).click();
  await page.locator('button[data-key=layout][data-value=Campo]').click();
  await page.getByRole('button',{name:'Guardar tarjeta'}).click();
  await page.getByText('Tarjeta guardada.').waitFor();
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await login();
  assert.equal(await page.locator('#trainer-name').textContent(),'Marea');
  assert.equal(await page.getByLabel('Paleta base').inputValue(),'coral');
  assert.equal(await page.getByLabel('Región de origen').inputValue(),'Sinnoh');
  assert.equal(await page.locator('[name=avatarPokemon]').inputValue(),'7');
  assert.equal(await page.locator('button[data-key=layout][data-value=Campo]').getAttribute('aria-pressed'),'true');
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:900});
    for(const theme of ['light','dark']){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.LEAGUE_CAPTURES){await page.locator('#trainer-profile').screenshot({path:require('node:path').join(process.env.LEAGUE_CAPTURES,width+'-'+theme+'.png')})}
      await page.locator('#card-flip').click();
      const download=page.waitForEvent('download',{timeout:5000});
      await page.locator('#card-png').click();
      assert.equal((await download).suggestedFilename(),'neggydex-tarjeta.png');
    }
  }
  await page.evaluate(()=>{btMode('pvp');btStart()});
  assert.equal(await page.locator('#lan-panel').evaluate(panel=>panel.hidden),false);
  await Promise.all([page.waitForNavigation(),page.locator('#trainer-logout').click()]);
  assert.equal(await page.locator('#lan-panel').evaluate(panel=>panel.hidden),true);
  assert.equal(await page.locator('#trainer-profile').evaluate(panel=>panel.hidden),true);

});

test('cloud library validates data, isolates accounts, survives restart and rejects concurrent writes',async()=>{
  const {createTrainerAccounts}=await import('../online/accounts.mjs');
  const {accounts,store}=await setup();
  const first=(await accounts.register('CloudOne',password)).session.token;
  const second=(await accounts.register('CloudTwo',password)).session.token;
  const teammate={id:25,mv:[{slug:'thunderbolt',n:'Rayo',t:'electric',c:'special'}],
    form:'cosplay',ability:'static',item:'lightball',nature:'timid',evs:{speed:252},ivs:{speed:31},level:50,tera:'electric'};
  const team={id:'team-1',name:'Mar',m:[teammate,null,null,null,null,null]};
  await assert.rejects(accounts.library(null),{statusCode:401});
  await assert.rejects(accounts.library(first,{version:0,favorites:[1026],teams:[]}),{statusCode:400});
  await assert.rejects(accounts.library(first,{version:0,favorites:[],teams:[{...team,id:"'"}]}),{statusCode:400});
  const writes=await Promise.allSettled([accounts.library(first,{version:0,favorites:[25,25],teams:[team]}),
    accounts.library(first,{version:0,favorites:[7],teams:[]})]);
  assert.equal(writes[0].status,'fulfilled');
  assert.equal(writes[1].reason.statusCode,409);
  assert.deepEqual(await accounts.library(second),{version:0,favorites:[],teams:[]});
  const restored=new MemoryStore();
  restored.documents=new Map(JSON.parse(JSON.stringify([...store.documents])));
  const restarted=createTrainerAccounts({store:restored});
  const newDevice=(await restarted.login('CloudOne',password)).session.token;
  assert.deepEqual(await restarted.library(newDevice),{version:1,favorites:[25],teams:[team]});
  await restarted.library(newDevice,{version:1,favorites:[],teams:[{...team,name:'Isla'}]});
  assert.equal((await restarted.library(first)).teams[0].name,'Isla');
  await restarted.library(first,{version:2,favorites:[],teams:[]});
  assert.deepEqual(await restarted.library(newDevice),{version:3,favorites:[],teams:[]});
  await restarted.library(first,{version:3,favorites:[7],teams:[team]});
  await restarted.deleteAccount(newDevice);
  await assert.rejects(restarted.library(first),{statusCode:401});
  assert.equal([...restored.documents.values()].some(doc=>doc.library),false);
});

test('two browsers import guest data and recover pending favorites without leaking to guests',async t=>{
  const {chromium}=require('playwright');
  const {createOnlineServer}=await import('../online/server.mjs');
  const {store,accounts}=await setup();
  await accounts.register('Isla',password);
  const api=createOnlineServer({trustHttpsProxy:true,trainerEnabled:true,trainerStore:store,serve:require('../lan/assets.cjs')});
  api.listen(0,'127.0.0.1');
  t.after(()=>api.close());
  await once(api,'listening');
  const base='http://127.0.0.1:'+api.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  let interrupted=false,loseReply=false,delayRead;
  async function device(width,guest){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    page.on('dialog',dialog=>dialog.accept());
    await page.route('https://**/*',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(!path.startsWith('/api/trainer/')||(interrupted&&guest&&path.endsWith('/library')))return route.abort();
      const response=await route.fetch({url:base+path,headers:{...route.request().headers(),Origin:'https://neggy.dev','X-Forwarded-Proto':'https'}});
      if(guest&&delayRead&&path.endsWith('/library')&&route.request().method()==='GET')await delayRead();
      if(loseReply&&path.endsWith('/library')&&route.request().method()==='POST'){loseReply=false;return route.abort()}
      await route.fulfill({response,headers:{...response.headers(),'Access-Control-Allow-Origin':base}});
    });
    await page.addInitScript(guest=>{
      localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n:Array(1025).fill('pikachu'),ty:Array(1025).fill(['electric'])}));
      if(guest){
        localStorage.setItem('neggydex_fav_v1','[7]');
        localStorage.setItem('neggydex_teams_v1',JSON.stringify({teams:[{id:'t-local',name:'Costa',m:[{id:7,mv:[]},null,null,null,null,null]}]}));
      }
    },guest);
    await page.goto(base);
    await page.locator('#b-trainer').click();
    await page.locator('#trainer-login-name').fill('Isla');
    await page.locator('#trainer-login-password').fill(password);
    await page.locator('#trainer-login-form button').click();
    await page.locator('#trainer-profile').waitFor();
    return page;
  }
  const mobile=await device(390,true);
  const desktop=await device(1440,false);
  await mobile.locator('#trainer-import').click();
  await mobile.getByText('Sincronizado',{exact:true}).waitFor();
  await mobile.locator('#trainer-import').click();
  await mobile.getByText('Los datos de invitado ya están en esta cuenta.').waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await desktop.locator('#cloud-sync').click();
  await desktop.waitForFunction(()=>FAV.has(7));
  await desktop.locator('#t-team').click();
  await desktop.locator('#saved').getByText('Costa').click();
  await desktop.locator('#t-name').fill('Costa nueva');
  await desktop.evaluate(()=>saveTeam(false));
  await desktop.getByText('Sincronizado',{exact:true}).waitFor();
  interrupted=true;
  await mobile.evaluate(()=>favToggle(25));
  await mobile.getByText(/Cambios pendientes.*No se pudo conectar/).waitFor();
  interrupted=false;
  await mobile.locator('#cloud-sync').click();
  await mobile.getByText('Sincronizado',{exact:true}).waitFor();
  assert.deepEqual(await mobile.evaluate(()=>[FAV.has(7),FAV.has(25),TEAMS.map(team=>team.name)]),[true,true,['Costa nueva']]);
  await desktop.locator('#cloud-sync').click();
  await desktop.waitForFunction(()=>FAV.has(25));
  await desktop.locator('#t-name').fill('Costa desde escritorio');
  await desktop.evaluate(()=>saveTeam(false));
  await desktop.getByText('Sincronizado',{exact:true}).waitFor();
  await mobile.locator('#t-team').click();
  await mobile.locator('#saved').getByText('Costa nueva').click();
  await mobile.locator('#t-name').fill('Costa desde móvil');
  await mobile.evaluate(()=>saveTeam(false));
  await mobile.getByText(/El mismo equipo cambió/).waitFor();
  assert.equal(await mobile.locator('#t-name').inputValue(),'Costa desde móvil');
  await mobile.locator('#cloud-reload').click();
  await mobile.locator('#saved').getByText('Costa desde escritorio').waitFor();
  loseReply=true;
  await mobile.evaluate(()=>favToggle(4));
  await mobile.getByText(/Cambios pendientes.*No se pudo conectar/).waitFor();
  await mobile.evaluate(()=>favToggle(4));
  await mobile.getByText('Sincronizado',{exact:true}).waitFor();
  assert.equal(await mobile.evaluate(()=>FAV.has(4)),false);
  await desktop.locator('#cloud-sync').click();
  await desktop.getByText('Sincronizado',{exact:true}).waitFor();
  assert.equal(await desktop.evaluate(()=>FAV.has(4)),false);
  const oldBattle=await mobile.evaluate(()=>localStorage.getItem(BK));
  await mobile.evaluate(()=>btImport(TEAMS[0].id));
  assert.equal(await mobile.evaluate(()=>BT.team[0]?.id),7);
  assert.equal(await mobile.evaluate(()=>localStorage.getItem(BK)),oldBattle);
  await mobile.locator('#b-trainer').click();
  await mobile.getByText('Ajustes y seguridad',{exact:true}).click();
  await mobile.getByLabel('Contraseña actual').fill('sin-enviar');
  interrupted=true;
  await mobile.evaluate(()=>favToggle(1));
  await mobile.getByText(/Cambios pendientes.*No se pudo conectar/).waitFor();
  mobile.removeAllListeners('dialog');
  mobile.once('dialog',dialog=>dialog.dismiss());
  await mobile.locator('#trainer-logout').click();
  assert.equal(await mobile.evaluate(()=>FAV.has(1)),true);
  mobile.on('dialog',dialog=>dialog.accept());
  interrupted=false;
  let releaseRead;
  const started=new Promise(resolve=>{
    delayRead=()=>new Promise(release=>{releaseRead=release;resolve()});
  });
  await mobile.locator('#cloud-sync').click();
  await started;
  await mobile.getByText('Ajustes y seguridad',{exact:true}).click();
  await mobile.locator('#trainer-logout').click();
  await mobile.locator('#trainer-login-form').waitFor();
  delayRead=null;
  const finished=mobile.waitForEvent('requestfinished',req=>new URL(req.url()).pathname.endsWith('/library'));
  releaseRead();
  await finished;
  assert.equal(await mobile.evaluate(()=>BT.team.some(Boolean)),false);
  assert.equal(await mobile.locator('#trainer-password-form input[type=password]').first().inputValue(),'');
  assert.deepEqual(await mobile.evaluate(()=>[[...FAV],TEAMS.map(team=>team.name),JSON.parse(localStorage.getItem('neggydex_fav_v1'))]),[[7],['Costa'],[7]]);
  await mobile.locator('#trainer-login-name').fill('Isla');
  await mobile.locator('#trainer-login-password').fill(password);
  await mobile.locator('#trainer-login-form button').click();
  await mobile.getByText('Ajustes y seguridad',{exact:true}).click();
  await mobile.getByLabel('Contraseña actual').fill(password);
  await mobile.getByLabel('Contraseña nueva').fill('nueva-isla-segura-2026');
  await mobile.getByRole('button',{name:'Cambiar contraseña'}).click();
  await mobile.locator('#trainer-security-status').getByText('Cambios guardados.').waitFor();
  await desktop.locator('#cloud-sync').click();
  await desktop.locator('#b-trainer').click();
  await desktop.getByText('La sesión ha caducado o se cerró en otra pestaña.').waitFor();
  assert.ok(await desktop.locator('#trainer-profile').isHidden());
  await mobile.locator('#trainer-delete').click();
  await mobile.getByText('Cuenta eliminada.',{exact:true}).waitFor();
  assert.equal(await accounts.isUsernameReserved('Isla'),false);

});

test('registration retains the username when Cosmos commits before the response is lost',async()=>{
  const {accounts,store}=await setup();
  const batch=store.batch.bind(store);
  store.batch=async(...args)=>{await batch(...args);throw Error('response lost')};
  const created=await accounts.register('Luna',password);
  const reopened=await accounts.login('luna',password);
  assert.equal(created.account.userId,reopened.account.userId);
  await assert.rejects(accounts.register('Luna',password),{statusCode:409});
});

test('registration admission has an instance budget and disabled registration skips password work',async()=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const {Readable}=require('node:stream');
  let calls=0,time=0;
  const accounts={registrationEnabled:false,async register(){calls++;return {session:{}}}};
  const api=createTrainerApi({accounts,now:()=>time,requireHttps:false});
  async function submit(peer){
    const req=Readable.from([Buffer.from('{}')]);
    Object.assign(req,{method:'POST',url:'/api/trainer/auth/register',headers:{'content-type':'application/json'},socket:{remoteAddress:peer}});
    let status;
    await api(req,{writeHead(code){status=code},end(){},setHeader(){}});
    return status;
  }
  assert.equal(await submit('peer'),403);
  assert.equal(calls,0);
  accounts.registrationEnabled=true;
  for(let i=0;i<30;i++)assert.equal(await submit('192.0.2.'+(i+1)),201);
  assert.equal(await submit('192.0.2.31'),429);
  assert.equal(calls,30);
  time+=15*60*1000;
  assert.equal(await submit('192.0.2.31'),201);
});

test('an untrusted HTTP transport cannot assert TLS',async t=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const server=createServer(createTrainerApi({accounts:{}})).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/trainer/auth/status',{
    headers:{'X-Forwarded-Proto':'https'}
  });
  assert.equal(result.status,426);
});

test('Azure Client-IP rate limits normalize ports and ignore untrusted headers',async()=>{
  const {createTrainerApi}=await import('../online/trainer-api.mjs');
  const {Readable}=require('node:stream');
  const handler=trustAzureClientIp=>createTrainerApi({
    accounts:{registrationEnabled:true,async register(){return {session:{}}}},
    requireHttps:false,trustAzureClientIp
  });
  const submit=async(api,peer,clientIp,forwardedIp=clientIp)=>{
    const req=Readable.from([Buffer.from('{}')]);
    Object.assign(req,{method:'POST',url:'/api/trainer/auth/register',socket:{remoteAddress:peer},
      headers:{'content-type':'application/json','client-ip':clientIp,'x-forwarded-for':forwardedIp,
        'x-client-ip':forwardedIp,'x-original-client-ip':forwardedIp,forwarded:'for='+forwardedIp}});
    let status;
    await api(req,{writeHead(code){status=code},end(){},setHeader(){}});
    return status;
  };
  const direct=handler(false),azure=handler(true),azureV4=handler(true),unknown=handler(true);
  const invalid=['198.51.100.2, 198.51.100.3','198.51.100.2:65536','[198.51.100.2]:443',
    '198.51.100.2:0','198.51.100.2:abc','[fe80::1%eth0]:443','[2001:db8::1]',undefined,''];
  for(let i=1;i<=10;i++){
    assert.equal(await submit(direct,'192.0.2.1','198.51.100.'+i),201);
    assert.equal(await submit(azure,'10.0.0.'+i,i%2?'2001:db8::1':'[2001:0db8:0:0:0:0:0:1]:'+(1000+i)),201);
    assert.equal(await submit(azureV4,'10.0.0.'+i,i%2?'198.51.100.2':'198.51.100.2:'+(1000+i),'203.0.113.'+i),201);
    assert.equal(await submit(unknown,'10.0.0.'+i,invalid[i%invalid.length],'203.0.113.'+i),201);
  }
  assert.equal(await submit(direct,'::ffff:192.0.2.1','198.51.100.11'),429);
  assert.equal(await submit(azure,'10.0.0.12','2001:db8::1'),429);
  assert.equal(await submit(azure,'10.0.0.12','2001:db8::2'),201);
  assert.equal(await submit(azureV4,'10.0.0.12','[::ffff:198.51.100.2]:2000'),429);
  assert.equal(await submit(azureV4,'10.0.0.12','198.51.100.3:2000'),201);
  assert.equal(await submit(unknown,'10.0.0.12',undefined,'203.0.113.12'),429);
});

test('card designs isolate private fields and validate artwork at the account boundary',async()=>{
  const {defaultDesign}=await import('../online/card-design.mjs');
  const {accounts}=await setup();
  const {session}=await accounts.register('CardDemo',password);
  const card={displayName:'Luna',avatarPokemon:25,cardTheme:'mar',design:{...defaultDesign}};
  for(const change of [{trainer:'https://example.org/a.png'},{color:'red'},{title:'DEV'},{x:-1},{scale:1.5},{shiny:'yes'},{form:10034},{script:'unused'}]){
    await assert.rejects(accounts.saveCard(session.token,{...card,design:{...card.design,...change}}),{statusCode:400});
  }
  await accounts.saveCard(session.token,card);
  const saved=await accounts.saveCard(session.token,{version:1,displayName:'Luna',avatarPokemon:7,cardTheme:'mar'});
  assert.deepEqual(saved.design,card.design);
});

test('progression preserves provenance, account ownership and idempotent rewards',async t=>{
  const {store,accounts,createTrainerApi}=await setup();
  const {createProgression}=await import('../online/progression-service.mjs');
  const {creditMatch}=await import('../online/progression-store.mjs');
  const a=await accounts.register('ProgresoA',password),b=await accounts.register('ProgresoB',password);
  const old=process.env.TRAINER_FOUNDER_ID;
  process.env.TRAINER_FOUNDER_ID=a.account.userId;
  t.after(()=>{if(old===undefined)delete process.env.TRAINER_FOUNDER_ID;else process.env.TRAINER_FOUNDER_ID=old});
  let now=Date.now();
  const progression=createProgression({store,accounts,now:()=>now});
  const server=createServer(createTrainerApi({accounts,progression,requireHttps:false})).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port+'/api/trainer/progression';
  const request=(session,body,path='')=>fetch(root+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(session?{Authorization:'Bearer '+session.token}:{}),'Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  assert.equal((await request(null)).status,401);
  assert.equal((await request(b.session,{equip:{kind:'title',id:'dev'}})).status,400);
  assert.equal((await request(b.session,{activity:['competitive:win']})).status,400);
  assert.equal((await request(b.session,{verified:{wins:99},activity:['dex:1']})).status,400);
  assert.equal((await request(b.session,{equip:{kind:'intro',id:'league-intro'}})).status,400);
  const boot=await (await request(a.session)).json();
  assert.ok(boot.earned.dev);
  assert.equal((await (await request(a.session,{equip:{kind:'title',id:'dev'}})).json()).equipped.title,'dev');
  assert.equal(boot.level,1);
  const discoveries=Array.from({length:12},(_,i)=>'dex:'+(i+1));
  await store.delete('stats',b.account.userId);
  const body={activity:discoveries};
  await Promise.all([request(b.session,body),request(b.session,body)]);
  const bProgress=await (await request(b.session)).json();
  assert.equal(bProgress.experience,36);
  assert.ok(bProgress.earned.route);
  assert.equal(boot.earned.route,undefined);
  assert.equal((await request(b.session,{equip:{kind:'title',id:'specialist'}})).status,400);
  assert.equal((await (await request(b.session,{equip:{kind:'frame',id:'route-frame'}})).json()).equipped.frame,'route-frame');

  const {ticket}=await (await request(a.session,{},'/ticket')).json();
  assert.equal((await progression.verify(await progression.consume(ticket))).account.userId,a.account.userId);
  assert.equal(await progression.consume(ticket),null);
  const expiring=progression.ticket(await accounts.authenticate(a.session.token));now+=45001;
  assert.equal(await progression.consume(expiring),null);
  const ai=await accounts.authenticate(a.session.token),bi=await accounts.authenticate(b.session.token);
  const credit=(id,won)=>creditMatch(store,ai.account.userId,bi.account.userId,id,won,now);
  await Promise.all([credit('match-a',true),credit('match-a',true)]);
  await credit('match-b',false);
  const ri=await accounts.login('progresoa',password);
  const settled=await (await request(ri.session)).json();
  assert.deepEqual(settled.verified,{matches:2,wins:1,rivals:1,rivalWins:1});
  assert.equal(settled.experience,100);
  delete process.env.TRAINER_FOUNDER_ID;
  const revoked=await (await request(ri.session)).json();
  assert.equal(revoked.earned.dev,undefined);
  assert.equal(revoked.equipped.title,undefined);
  const revokedTicket=await (await request(ri.session,{},'/ticket')).json();
  assert.equal((await progression.consume(revokedTicket.ticket)).presentation.title,undefined);
  await accounts.logout(a.session.token);
  assert.equal(await progression.verify(ai),null);
  await accounts.deleteAccount(ri.session.token);
  assert.equal(await store.get('progress-match:match-a',ai.account.userId),null);
});

test('server awards a completed Online competitive battle to the two ticket owners',{timeout:15000},async t=>{
  const {WebSocket}=require('ws');
  const {createOnlineServer}=await import('../online/server.mjs');
  const {store,accounts}=await setup();
  const create=store.create.bind(store);
  let releaseWrite,writing;
  const waitingForWrite=new Promise(resolve=>writing=resolve);
  const holdResult=new Promise(resolve=>releaseWrite=resolve);
  t.after(releaseWrite);
  store.create=async doc=>{
    if(doc.type==='progress-result'){writing(doc);await holdResult}
    return create(doc);
  };
  const a=await accounts.register('LigaRojo',password),b=await accounts.register('LigaAzul',password);
  const server=createOnlineServer({trainerEnabled:true,trainerStore:store,trustHttpsProxy:true}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port,origin='https://neggy.dev';
  async function connect(account,name){
    const res=await fetch('http://'+host+'/api/trainer/progression/ticket',{
      method:'POST',headers:{Origin:origin,Authorization:'Bearer '+account.session.token,'X-Forwarded-Proto':'https'}
    });
    assert.equal(res.status,200);
    const {ticket}=await res.json();
    const ws=new WebSocket('ws://'+host+'/ws',{origin});
    t.after(()=>ws.terminate());
    const inbox=[];
    ws.on('message',data=>inbox.push(JSON.parse(data)));
    await once(ws,'open');
    const send=(type,body={})=>ws.send(JSON.stringify({type,...body}));
    async function take(type,check=()=>true){
      for(let i=0;i<240;i++){
        const error=inbox.find(msg=>msg.type==='error');
        assert.equal(error,undefined,error?.message);
        const index=inbox.findIndex(msg=>msg.type===type&&check(msg));
        if(index!==-1)return inbox.splice(0,index+1).at(-1);
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      assert.fail(name+' esperaba '+type);
    }
    send('hello',{name,ticket});
    await take('directory');
    return {send,take,inbox};
  }
  const red=await connect(a,'LigaRojo'),blue=await connect(b,'LigaAzul');
  red.send('private');
  const {code}=await red.take('directory',m=>m.code);
  blue.send('code',{code});
  const [left,right]=await Promise.all([red.take('state'),blue.take('state')]);
  const format='gen9bssregi',room=left.room;
  red.send('ready',{room,ready:true,competitive:format,team:[445,51,450].map(id=>({id,moves:['earthquake'],evs:{atk:252}}))});
  blue.send('ready',{room,ready:true,competitive:format,team:[129,349,298].map(id=>({id,moves:['splash']}))});
  await red.take('state',s=>s.players.every(p=>p.ready));
  red.send('start',{room,rival:right.id,format});
  const results=predicate=>Promise.all([red.take('state',predicate),blue.take('state',predicate)]);
  let boards=await results(s=>s.match);
  let replacement=2;
  for(let turn=0;turn<8&&!boards[0].match.state.over;turn++){
    const revision=boards[0].match.revision;
    for(const [i,p] of [red,blue].entries()){
      const match=boards[i].match,req=match.request;
      if(!req||req.wait)continue;
      const choice=req.teamPreview?'team 123':req.forceSwitch?'switch '+replacement++:'move 1';
      p.send('action',{room,match:match.id,revision,kind:'competitive',choice});
    }
    const updated=results(s=>s.match?.revision>revision);
    const doc=await Promise.race([updated.then(()=>null),waitingForWrite]);
    if(doc){
      assert.deepEqual(doc.players,[a.account.userId,b.account.userId]);
      assert.equal(doc.winner,0);
      assert.ok([red,blue].every(player=>player.inbox.every(msg=>!msg.match?.state.over)));
      releaseWrite();
    }
    boards=await updated;
  }
  assert.equal(boards[0].match.state.over,'p');
  await Promise.all([red.take('progression'),blue.take('progression')]);
  const winner=(await store.get('stats',a.account.userId)).progress.verified;
  const rival=(await store.get('stats',b.account.userId)).progress.verified;
  assert.deepEqual(winner,{matches:1,wins:1,rivals:1,rivalWins:1});
  assert.deepEqual(rival,{matches:1,wins:0,rivals:1,rivalWins:0});
  assert.equal(await store.get(boards[0].match.id,'progression-results'),null);
});

test('a restarted server recovers a durable result after one account has already received it',async t=>{
  const {createProgressionResults}=await import('../online/progression-results.mjs');
  const {creditMatch}=await import('../online/progression-store.mjs');
  const {createOnlineServer}=await import('../online/server.mjs');
  const {store,accounts}=await setup();
  const a=(await accounts.register('ReinicioA',password)).account.userId;
  const b=(await accounts.register('ReinicioB',password)).account.userId;
  const id='match-restart',at=Date.now();
  const results=createProgressionResults(store);
  await Promise.all([results.record(id,[a,b],0,at),results.record(id,[a,b],0,at)]);
  await assert.rejects(results.record(id,[a,b],1,at),{statusCode:409});
  await creditMatch(store,a,b,id,true,at);
  // Start with a new store instance and an empty in-memory server.
  const restarted=new MemoryStore();
  restarted.documents=new Map(structuredClone([...store.documents]));
  const server=createOnlineServer({trainerEnabled:true,trainerStore:restarted}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  for(let i=0;i<100&&await restarted.get(id,'progression-results');i++){
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(await restarted.get(id,'progression-results'),null);
  assert.deepEqual((await restarted.get('stats',a)).progress.verified,{matches:1,wins:1,rivals:1,rivalWins:1});
  assert.deepEqual((await restarted.get('stats',b)).progress.verified,{matches:1,wins:0,rivals:1,rivalWins:0});
  const replay=createProgressionResults(restarted);
  await replay.record(id,[a,b],0,at);
  await Promise.all([replay.recover(),replay.recover()]);
  assert.equal(await restarted.get(id,'progression-results'),null);
  assert.equal((await restarted.get('stats',a)).progress.verified.matches,1);
  assert.equal((await restarted.get('stats',b)).progress.verified.matches,1);
});
