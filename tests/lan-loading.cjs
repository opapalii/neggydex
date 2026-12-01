const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');

test('loads the PvP module graph over HTTP when an old teams module is cached',async t=>{
  const server=createServer((req,res)=>{
    if(req.url==='/lan/teams.mjs'||req.url==='/lan/teams.mjs?v=2') {
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'max-age=600'});
      return res.end('export const roster = []; export function makeMon() {}');
    }
    serve(req,res);
  }).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');

  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']
  });
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const errors=[], modules=new Map();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.pathname==='/battle.js'||url.pathname.startsWith('/lan/')) modules.set(url.pathname,{url,response});
  });
  await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
    t:Date.now(),n:Array(1025).fill('bulbasaur'),ty:Array(1025).fill(['grass'])
  })));
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
  await page.locator('#t-battle').click();
  await page.locator('#bt-mode-pvp').click();
  await page.locator('#bt-go').click();

  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#lan-connect').isVisible(),true);
  assert.deepEqual([...modules.keys()].sort(),['/battle.js','/lan/client.js','/lan/peer.mjs','/lan/session.mjs','/lan/teams.mjs']);
  const version=modules.get('/lan/client.js').url.search;
  assert.ok(version);
  for(const {url,response} of modules.values()) {
    assert.equal(url.search,version);
    assert.equal(response.status(),200);
    assert.match(response.headers()['content-type'],/^(text|application)\/javascript(?:;|$)/i);
  }
});
