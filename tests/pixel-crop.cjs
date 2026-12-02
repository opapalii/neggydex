const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
after(()=>server.close());

test('Zoom pixel reveals only a real canvas crop until the final level',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce'});
    await page.route('https://**/*',route=>{
      if(route.request().url().includes('/versions/generation-v/black-white/1.png'))return route.fulfill({
        status:200,contentType:'image/svg+xml',headers:{'Access-Control-Allow-Origin':'*'},
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="90" height="80"><rect x="10" y="10" width="70" height="60" fill="#42a64b"/><rect x="35" y="18" width="20" height="12" fill="#fff"/></svg>'
      });
      return route.abort();
    });
    await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
      t:Date.now(),n:Array.from({length:1025},(_,i)=>i?'pokemon'+(i+1):'bulbasaur'),ty:Array.from({length:1025},()=>['grass'])
    })));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.card');
    await page.locator('#t-games').click();
    await page.evaluate(()=>Math.random=()=>0);
    await page.getByRole('button',{name:/Zoom pixel/}).click();
    await page.waitForSelector('#z-crop');
    const initial=await page.locator('#z-crop').evaluate(canvas=>({
      tag:canvas.tagName,width:canvas.width,height:canvas.height,drag:canvas.draggable,
      visible:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some((value,index)=>index%4===3&&value>0)
    }));
    assert.equal(initial.tag,'CANVAS');
    assert.equal(initial.drag,false);
    assert.equal(initial.visible,true);
    assert.ok(initial.width<90&&initial.height<80);
    await page.evaluate(()=>{XG.lvl=1;XM.z.render()});
    const expanded=await page.locator('#z-crop').evaluate(canvas=>[canvas.width,canvas.height]);
    assert.ok(expanded[0]>initial.width&&expanded[1]>initial.height);
    await page.evaluate(()=>{XG.lvl=5;XM.z.render()});
    assert.deepEqual(await page.locator('#z-crop').evaluate(canvas=>[canvas.width,canvas.height]),[90,80]);
    assert.equal(await page.locator('#z-lbl').innerText(),'Vista completa');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }finally{await browser.close()}
});
