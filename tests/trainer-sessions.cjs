const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {once} = require('node:events');
const {readFile,mkdtemp,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {createHash,webcrypto} = require('node:crypto');
const {MemoryStore} = require('./helpers/memory-store.cjs');
const serve = require('../lan/assets.cjs');

const password = 'trainer-vault-test-only';
const minute = 60_000;
const day = 24 * 60 * minute;
const tokenHash = value => createHash('sha256').update(value).digest('hex');

async function keyPair() {
  const {privateKey, publicKey} = await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  return {privateKey,browserKey:Buffer.from(await webcrypto.subtle.exportKey('spki',publicKey)).toString('base64url')};
}
async function proof(key, operation, id, nonce) {
  const message = Buffer.from(`neggydex:trainer-session:v1:${operation}:${id}${nonce ? ':'+nonce : ''}`);
  return Buffer.from(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,message)).toString('base64url');
}
function listen(t, server, host) {
  server.listen(0,host);
  t.after(() => new Promise(resolve => {server.close(resolve);server.closeAllConnections();}));
  return once(server,'listening').then(()=>server.address().port);
}

async function fixture(t) {
  const [{createTrainerAccounts},{createTrainerApi},{createProgression},{createSocial}]=await Promise.all([
    import('../online/accounts.mjs'),import('../online/trainer-api.mjs'),import('../online/progression-service.mjs'),import('../online/social.mjs')
  ]);
  const store=new MemoryStore();
  let time=Date.now();
  const now=()=>time;
  const accounts=createTrainerAccounts({store,now,registrationEnabled:true});
  const progression=createProgression({store,accounts,now});
  const social=createSocial({store,now});
  let api, html;
  const frontPort=await listen(t,createServer((req,res)=>{
    if(req.url==='/foreign'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      return res.end('<!doctype html><title>Otro origen</title>');
    }
    if(req.url!=='/')return serve(req,res);
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end(html);
  }));
  const front=`http://localhost:${frontPort}`;
  const calls=[];
  const apiPort=await listen(t,createServer((req,res)=>{
    calls.push({path:req.url,method:req.method,origin:req.headers.origin,cookie:req.headers.cookie,
      digest:req.headers.authorization?tokenHash(req.headers.authorization.slice(7)):undefined});
    api(req,res);
  }),'127.0.0.1');
  const back=`http://127.0.0.1:${apiPort}`;
  html=(await readFile(join(__dirname,'..','index.html'),'utf8')).replace(
    "const TRAINER_API='https://neggydex-server-cwb5gkawgpemeue7.spaincentral-01.azurewebsites.net'",`const TRAINER_API='${back}'`);
  api=createTrainerApi({accounts,now,progression,social,allowedOrigin:front,requireHttps:false});
  const url=path=>back+'/api/trainer/'+path;
  async function send(path,{body,token,origin=front,method=body?'POST':'GET',headers={}}={}){
    const reply=await fetch(url(path),{method,headers:{...(origin?{Origin:origin}:{}),...(token?{Authorization:'Bearer '+token}:{}),
      ...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
    return {status:reply.status,headers:reply.headers,data:reply.status===204?null:await reply.json()};
  }
  async function post(path,body,status=200,options={}){
    const result=await send(path,{body,...options});
    assert.equal(result.status,status,JSON.stringify(result.data));
    return result.data;
  }
  return {store,accounts,progression,front,back,url,calls,send,post,advance:ms=>{time+=ms}};
}

test('la renovación consume un reto transaccional y mantiene el anclaje de los tickets con un acceso caducado',async t=>{
  const f=await fixture(t);
  const key=await keyPair();
  const legacy=await f.accounts.register('costa',password);
  const active=await f.post('auth/login',{username:'costa',password,browserKey:key.browserKey});
  assert.ok(active.sessionId);
  assert.equal(active.expiresIn,15*minute);
  const before=await f.accounts.authenticate(active.token);
  const {ticket}=await f.post('progression/ticket',{},200,{token:active.token});
  const socketIdentity=await f.progression.consume(ticket);
  assert.equal(await f.progression.consume(ticket),null);
  const {nonce}=await f.post('auth/session/challenge',{id:active.sessionId});
  const body={id:active.sessionId,nonce,proof:await proof(key,'renew',active.sessionId,nonce)};
  const outcomes=await Promise.all([f.send('auth/session/renew',{body}),f.send('auth/session/renew',{body})]);
  assert.deepEqual(outcomes.map(result=>result.status).sort(),[200,409]);
  const renewed=outcomes.find(result=>result.status===200).data;
  assert.equal((await f.accounts.authenticate(renewed.token)).session.id,before.session.id);
  assert.equal((await f.accounts.authenticate(legacy.session.token)).account.userId,before.account.userId);
  const data=JSON.stringify([...f.store.documents.values()]);
  for(const secret of [password,active.token,renewed.token,legacy.session.token])assert.ok(!data.includes(secret));
  f.advance(16*minute);
  assert.equal((await f.send('auth/me',{token:active.token})).status,401);
  assert.equal((await f.accounts.battleIdentity(before.session.id)).account.userId,before.account.userId);
  assert.equal((await f.progression.verify(socketIdentity)).account.userId,before.account.userId);
  const fresh=await f.post('auth/session/challenge',{id:active.sessionId});
  f.advance(61_000);
  await f.post('auth/session/renew',{id:active.sessionId,nonce:fresh.nonce,proof:await proof(key,'renew',active.sessionId,fresh.nonce)},409);
  f.advance(30*day);
  await f.post('auth/session/challenge',{id:active.sessionId},401);
  assert.equal(await f.accounts.battleIdentity(before.session.id),null);
});

test('origen, propósito de la firma, revocación y cambio de contraseña delimitan la sesión',async t=>{
  const f=await fixture(t);
  const key=await keyPair(), wrong=await keyPair();
  const logged=await f.post('auth/register',{username:'sierra',password,browserKey:key.browserKey},201);
  const other=await f.post('auth/login',{username:'sierra',password,browserKey:wrong.browserKey});
  await f.post('auth/login',{username:'sierra',password,browserKey:key.browserKey},403,{origin:null});
  const preflight=await f.send('auth/session/renew',{method:'OPTIONS',headers:{'Access-Control-Request-Method':'POST'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),f.front);
  assert.equal(preflight.headers.get('access-control-allow-credentials'),null);
  await f.post('auth/session/challenge',{id:logged.sessionId},403,{origin:'https://otro.invalid'});
  await f.post('auth/session/challenge',{id:logged.sessionId},403,{origin:null});
  await f.post('auth/session/challenge',{id:logged.sessionId},415,{headers:{'Content-Type':'text/plain'}});
  const signature=await proof(key,'revoke',logged.sessionId);
  const {nonce}=await f.post('auth/session/challenge',{id:logged.sessionId});
  await f.post('auth/session/renew',{id:logged.sessionId,nonce,proof:signature},401);
  await f.post('auth/session/renew',{id:logged.sessionId,nonce,proof:await proof(wrong,'renew',logged.sessionId,nonce)},401);
  const {ticket}=await f.post('progression/ticket',{},200,{token:logged.token});
  await f.post('auth/session/revoke',{id:logged.sessionId,proof:signature},403,{origin:'https://otro.invalid'});
  assert.equal((await f.send('auth/me',{token:logged.token})).status,200);
  await f.post('auth/session/revoke',{id:logged.sessionId,proof:signature});
  await f.post('auth/session/revoke',{id:logged.sessionId,proof:signature});
  assert.equal(await f.progression.consume(ticket),null);
  assert.equal((await f.send('auth/me',{token:logged.token})).status,401);
  assert.equal((await f.send('auth/me',{token:other.token})).status,200);
  const newPassword='new-trainer-vault-test';
  const changed=await f.post('auth/password',{currentPassword:password,newPassword},200,{token:other.token});
  assert.notEqual(changed.sessionId,other.sessionId);
  await f.post('auth/session/challenge',{id:other.sessionId},401);
  const fresh=await f.post('auth/session/challenge',{id:changed.sessionId});
  const renewed=await f.post('auth/session/renew',{id:changed.sessionId,nonce:fresh.nonce,
    proof:await proof(wrong,'renew',changed.sessionId,fresh.nonce)});
  assert.equal((await f.send('auth/account',{method:'DELETE',token:renewed.token})).status,200);
  await f.post('auth/session/challenge',{id:changed.sessionId},401);
  assert.equal([...f.store.documents.values()].some(doc=>doc.publicKey),false);
});

async function seed(f,name,favorite){
  const {session}=await f.accounts.register(name,password);
  await f.accounts.saveCard(session.token,{displayName:name,avatarPokemon:favorite,cardTheme:'mar'});
  await f.accounts.library(session.token,{version:0,favorites:[favorite],teams:[{id:'equipo',name:`${name} <b data-session-test>`,
    m:[{id:favorite,mv:[{slug:'tackle',n:'Tackle',t:'normal',c:'physical',p:'<b data-session-test>',pp:35}]},null,null,null,null,null]}]});
}

async function savedCredential(page){
  return page.evaluate(async()=>{
    const entry=await new Promise((resolve,reject)=>{
      const open=indexedDB.open('neggydex-trainer-session',1);
      open.onsuccess=()=>{
        const db=open.result;
        try{
          const read=db.transaction('records').objectStore('records').get('current');
          read.onsuccess=()=>{db.close();resolve(read.result)};
          read.onerror=()=>reject(read.error);
        }catch(error){db.close();reject(error)}
      };
      open.onerror=()=>reject(open.error);
    });
    if(!entry)return null;
    let exportable=true;
    try{await crypto.subtle.exportKey('pkcs8',entry.privateKey)}catch{exportable=false}
    return {id:entry.id,keys:Object.keys(entry).sort(),exportable,proof:entry.revoke,
      webStorage:JSON.stringify([Object.values(localStorage),Object.values(sessionStorage)]),cookies:document.cookie};
  });
}

test('Chromium y un segundo navegador restauran tras cerrar el proceso, aíslan cuentas y revocan al recuperar red',async t=>{
  const {chromium,firefox}=require('playwright');
  const f=await fixture(t);
  await Promise.all([seed(f,'costa',25),seed(f,'sierra',7)]);
  const directory=await mkdtemp(join(tmpdir(),'neggydex-vault-'));
  const browsers=new Set();
  t.after(async()=>{
    await Promise.allSettled([...browsers].map(browser=>browser.close()));
    await rm(directory,{force:true,recursive:true});
  });
  async function open(index){
    const useFirefox=index===1&&process.env.FIREFOX_PATH;
    const options=useFirefox?{executablePath:process.env.FIREFOX_PATH,channel:'moz-firefox',firefoxUserPrefs:{'network.cookie.cookieBehavior':1}}:
      {executablePath:(index===1&&process.env.SECOND_CHROMIUM_PATH)||process.env.CHROMIUM_PATH||'/usr/bin/chromium',
        args:['--no-sandbox','--test-third-party-cookie-phaseout']};
    const browser=await (useFirefox?firefox:chromium).launchPersistentContext(join(directory,'browser'+index),options);
    browsers.add(browser);
    await browser.route('https://**/*',route=>route.abort());
    await browser.addInitScript(()=>{
      if(!localStorage.getItem('neggydex_base_v1'))localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
        n:Array.from({length:1025},(_,i)=>({7:'squirtle',25:'pikachu'})[i+1]||'pokemon'+(i+1)),ty:Array.from({length:1025},()=>['normal'])}));
    });
    const page=browser.pages()[0];
    page.setDefaultTimeout(14_000);
    const url=f.front+'/#/trainer';
    if(page.url()!==url)await page.goto(url,{waitUntil:'domcontentloaded'});
    return {browser,page};
  }
  async function login(page,username){
    await page.locator('#trainer-login-form [name=username]').fill(username);
    await page.locator('#trainer-login-form [name=password]').fill(password);
    await page.getByRole('button',{name:'Entrar en mi cuenta',exact:true}).click();
    await page.locator('#trainer-profile').waitFor();
    assert.equal(await page.locator('#trainer-name').textContent(),username);
  }
  let left=await open(0), right=await open(1);
  await Promise.all([login(left.page,'costa'),login(right.page,'sierra')]);
  const a=await savedCredential(left.page), b=await savedCredential(right.page);
  assert.notEqual(a.id,b.id);
  for(const record of [a,b]){
    assert.deepEqual(record.keys,['id','privateKey','revoke']);
    assert.equal(record.exportable,false);
    assert.equal(record.cookies,'');
    assert.doesNotMatch(record.webStorage,/nd1\.|trainer-vault-test-only/);
  }
  await left.page.evaluate(()=>appearancePref('appearance','dark'));
  await left.browser.close(); await right.browser.close();
  left=await open(0); right=await open(1);
  for(const [browser,name] of [[left,'costa'],[right,'sierra']]){
    await browser.page.locator('#trainer-profile').waitFor();
    assert.equal(await browser.page.locator('#trainer-name').textContent(),name);
  }
  let point=f.calls.length;
  await left.page.reload({waitUntil:'domcontentloaded'});
  await left.page.locator('#trainer-profile').waitFor();
  const restore=f.calls.slice(point).filter(call=>call.method!=='OPTIONS');
  for(const path of ['auth/session/challenge','auth/session/renew','auth/me']){
    assert.equal(restore.filter(call=>call.path.endsWith(path)).length,1,path);
  }
  assert.ok(restore.every(call=>!call.cookie));
  assert.equal(await left.page.locator('html').getAttribute('data-theme'),'dark');
  const foreign=await right.browser.newPage();
  await foreign.goto(f.front.replace('localhost','127.0.0.1')+'/foreign');
  const submitted=await foreign.evaluate(async({url,id,proof})=>{
    try{
      await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,proof})});
      return true;
    }catch{return false}
  },{url:f.url('auth/session/revoke'),id:a.id,proof:a.proof});
  assert.equal(submitted,false);
  assert.ok(await f.store.get('browser:'+a.id,'session:browser:'+a.id));
  await foreign.close();
  await left.page.locator('#t-team').click();
  assert.match(await left.page.locator('#saved').textContent(),/costa <b data-session-test>/);
  assert.equal(await left.page.locator('[data-session-test]').count(),0);
  await left.page.locator('#t-battle').click();
  await left.page.locator('#bt-imp').selectOption('equipo');
  assert.equal(await left.page.locator('[data-session-test]').count(),0);
  await right.page.locator('#t-team').click();
  assert.match(await right.page.locator('#saved').textContent(),/sierra/);
  assert.doesNotMatch(await right.page.locator('#saved').textContent(),/costa/);

  await left.browser.route(f.url('auth/session/challenge'),route=>route.abort());
  await left.page.goto(f.front+'/#/trainer',{waitUntil:'domcontentloaded'});
  await left.page.reload({waitUntil:'domcontentloaded'});
  await left.page.locator('#trainer-session-retry').waitFor();
  assert.equal((await savedCredential(left.page)).id,a.id);
  await left.browser.unroute(f.url('auth/session/challenge'));
  await left.page.locator('#trainer-session-retry').click();
  await left.page.locator('#trainer-profile').waitFor();
  point=f.calls.length;
  f.advance(16*minute);
  await left.page.locator('#t-team').click();
  await left.page.locator('#cloud-sync').click();
  await left.page.getByText('Sincronizado',{exact:true}).waitFor();
  assert.equal(f.calls.slice(point).filter(call=>call.path.endsWith('/renew')&&call.method==='POST').length,1);

  const otherTab=await left.browser.newPage();
  otherTab.setDefaultTimeout(14_000);
  await otherTab.goto(f.front+'/#/trainer',{waitUntil:'domcontentloaded'});
  await otherTab.locator('#trainer-profile').waitFor();
  await left.browser.route(f.url('auth/session/revoke'),route=>route.abort());
  await left.page.locator('#b-trainer').click();
  await left.page.locator('#trainer-logout').click();
  await left.page.locator('#trainer-service').getByText(/servidor no confirmó/).waitFor();
  assert.equal(await savedCredential(left.page),null);
  await otherTab.getByText('La sesión ha caducado o se cerró en otra pestaña.').waitFor();
  assert.ok(await f.store.get('browser:'+a.id,'session:browser:'+a.id));
  await left.browser.close();
  left=await open(0);
  await left.page.locator('#trainer-login-fields:enabled').waitFor();
  assert.ok(await left.page.locator('#trainer-profile').isHidden());
  await t.waitFor(async()=>!await f.store.get('browser:'+a.id,'session:browser:'+a.id));
  assert.ok(await f.store.get('browser:'+b.id,'session:browser:'+b.id));
  f.advance(30*day);
  await right.page.goto(f.front+'/#/trainer',{waitUntil:'domcontentloaded'});
  await right.page.reload({waitUntil:'domcontentloaded'});
  await right.page.locator('#trainer-login-fields:enabled').waitFor();
  assert.equal(await savedCredential(right.page),null);
});
