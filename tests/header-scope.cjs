const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
after(()=>server.close());
for(const width of [390,768,1440])test(`trainer hero is not affected by the navigation header rules at ${width}px`,async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
    await page.route('https://**/*',r=>r.abort());
    await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n:Array.from({length:1025},(_,i)=>i?'pokemon'+(i+1):'bulbasaur'),ty:Array.from({length:1025},()=>['grass'])})));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.card');
    await page.evaluate(()=>view('trainer'));
    const hero=await page.locator('header.trainer-hero').evaluate(e=>({position:getComputedStyle(e).position,width:e.getBoundingClientRect().width}));
    assert.equal(hero.position,'static');
    assert.ok(hero.width>width*.6);
    const nav=await page.locator('#hd').evaluate(e=>getComputedStyle(e).position);
    assert.equal(nav,width>=1101?'fixed':'sticky');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }finally{await browser.close()}
});
