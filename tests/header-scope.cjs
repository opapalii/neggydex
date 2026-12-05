const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
after(()=>server.close());
for(const width of [390,768,1440])test(`shared navigation and focus work at ${width}px`,async()=>{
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
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>appearancePref('appearance',theme),theme);
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      const {wordmark,actions}=await page.locator('#hd').evaluate(header=>({
        wordmark:header.querySelector('.wm .t').getBoundingClientRect().right,
        actions:header.querySelector('.hacts').getBoundingClientRect().left
      }));
      if(width<=1100)assert.ok(wordmark+4<=actions,`Header wordmark ends at ${wordmark}, actions start at ${actions}`);
      await page.locator('#t-dex').focus();
      await page.keyboard.press('ArrowRight');
      const calc=page.locator('#t-calc');
      assert.equal(await calc.getAttribute('aria-current'),'page');
      assert.equal(await calc.evaluate(e=>e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle==='solid'),true);
      assert.ok((await calc.boundingBox()).height>=44);
      await page.keyboard.press('End');
      assert.equal(await page.locator('#t-games').getAttribute('aria-current'),'page');
      const play=page.locator('#memory-play');
      await play.focus();
      await page.evaluate(()=>toast('Bitácora de viaje'));
      const notice=page.locator('.toast.show');
      await notice.waitFor();
      assert.equal(await notice.getAttribute('role'),'status');
      assert.equal(await play.evaluate(e=>e.matches(':focus-visible')),true);
      if(width<=1100){
        const layout=await play.evaluate(e=>({
          header:document.getElementById('hd').getBoundingClientRect().bottom,
          nav:document.querySelector('.tabs').getBoundingClientRect().top,
          play:e.getBoundingClientRect(),
          notice:document.querySelector('.toast').getBoundingClientRect()
        }));
        assert.ok(layout.notice.bottom<=layout.header);
        assert.ok(layout.play.top>=layout.header&&layout.play.bottom<=layout.nav);
      }
      assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollBehavior),'auto');
      assert.equal(await notice.evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
  }finally{await browser.close()}
});
