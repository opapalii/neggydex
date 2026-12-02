const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {readFile}=require('node:fs/promises');
const vm=require('node:vm');
const {join}=require('node:path');

async function loadClient(t) {
  const htmlFile=join(__dirname,'..','index.html');
  const htmlContent=await readFile(htmlFile,'utf8');
  const server=createServer((req,res)=>{
    if(req.url!=='/'){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(htmlContent);
  }).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const response=await fetch('http://127.0.0.1:'+server.address().port);
  assert.equal(response.status,200);
  const html=await response.text();
  const classic=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .find(([,attributes])=>!/\b(?:type|src)=/.test(attributes));
  assert.ok(classic,'La aplicación debe incluir su script clásico.');
  new vm.Script(classic[2],{filename:'index.html'});
  const source=html.match(/<script type="module" id="trainer-client">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(source,'El cliente de entrenador debe cargarse junto con la página.');
  const url='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  return {html,clientModule:await import(url),source};
}

const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'Content-Type':'application/json'}
});

test('trainer navigation, disabled account forms and client load over real HTTP',async t=>{
  const {html,clientModule,source}=await loadClient(t);
  assert.match(html,/id="b-trainer"/);
  assert.match(html,/id="v-trainer"/);
  assert.match(html,/id="trainer-login-fields" disabled/);
  assert.match(html,/id="trainer-register-fields" disabled/);
  assert.match(html,/@media\(max-width:700px\)/);
  assert.doesNotMatch(source,/localStorage|sessionStorage/);
  const requests=[],token='a'.repeat(43);
  const client=clientModule.createTrainerClient({
    baseUrl:'https://mock.invalid',
    fetchImpl:async(url,options)=>{
      const path=new URL(url).pathname;
      requests.push({path,options});
      if(path.endsWith('/auth/status'))return json({available:true,registrationEnabled:true});
      if(path.endsWith('/auth/login'))return json({token,expiresAt:Date.now()+60000});
      if(path.endsWith('/auth/me'))return json({username:'ash',createdAt:1700000000000});
      if(path.endsWith('/auth/logout'))return json({ok:true});
      return json({error:'not found'},404);
    }
  });
  assert.equal((await client.status()).available,true);
  const identity=await client.login('ash','only-in-test-password');
  assert.equal(identity.username,'ash');
  assert.equal(client.authenticated,true);
  const login=requests.find(call=>call.path.endsWith('/auth/login'));
  const me=requests.find(call=>call.path.endsWith('/auth/me'));
  assert.equal(login.options.headers.Authorization,undefined);
  assert.equal(me.options.headers.Authorization,'Bearer '+token);
  assert.ok(requests.every(call=>call.options.credentials==='omit'));
  await client.logout();
  assert.equal(client.authenticated,false);
  assert.equal(requests.find(call=>call.path.endsWith('/auth/logout')).options.headers.Authorization,'Bearer '+token);
  const afterReload=clientModule.createTrainerClient({fetchImpl:async()=>json({})});
  assert.equal(afterReload.authenticated,false);
});

test('registration stays blocked when the server does not enable it',async t=>{
  const {clientModule}=await loadClient(t);
  const calls=[];
  const client=clientModule.createTrainerClient({
    baseUrl:'https://mock.invalid',
    fetchImpl:async(url)=>{
      calls.push(url);
      return json({available:true,registrationEnabled:false});
    }
  });
  await assert.rejects(client.register('ash','only-in-test-password'),/registro público está desactivado/i);
  assert.equal(calls.length,1);
  assert.match(calls[0],/auth\/status$/);
});

test('failed remote logout clears the in-memory token but reports the error',async t=>{
  const {clientModule}=await loadClient(t);
  const token='b'.repeat(43);
  const client=clientModule.createTrainerClient({
    baseUrl:'https://mock.invalid',
    fetchImpl:async url=>{
      const path=new URL(url).pathname;
      if(path.endsWith('/auth/status'))return json({available:true,registrationEnabled:false});
      if(path.endsWith('/auth/login'))return json({token,expiresAt:Date.now()+60000});
      if(path.endsWith('/auth/me'))return json({username:'misty',createdAt:1700000000000});
      return json({error:'No se pudo revocar la sesión.'},503);
    }
  });
  await client.login('misty','only-in-test-password');
  await assert.rejects(client.logout(),/revocar la sesión/);
  assert.equal(client.authenticated,false);
});
