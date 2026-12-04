// Capture the same offline fixture at the approved baseline and at HEAD.
const http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');
const output=process.argv[2];
if(!output)throw Error('Indica la carpeta para las capturas.');
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const server=http.createServer(serve);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for(const revision of ['77c6935','actual']){
   const page=await browser.newPage({reducedMotion:'reduce'});
   const errors=new Set();page.on('pageerror',e=>errors.add(e.message));
   await page.route('https://**/*',r=>r.abort());
   if(revision!=='actual')await page.route(/127\.0\.0\.1.*\/(?:index.html|assets\/trainer-league\.(?:css|mjs)|lan\/client.js)(?:\?.*)?$/,r=>{
    const file=new URL(r.request().url()).pathname.slice(1);
    const type=file.endsWith('html')?'text/html':file.endsWith('css')?'text/css':'text/javascript';
    return r.fulfill({contentType:type,body:execFileSync('git',['show',revision+':'+file],{maxBuffer:3000000})});
   });
   const species=require('@pkmn/sim').Dex.species.all().filter(p=>p.num>0&&p.num<=1025&&!p.forme);
   const names=Array(1025).fill('desconocido'),types=Array.from({length:1025},()=>[]);
   for(const p of species){names[p.num-1]=p.id;types[p.num-1]=p.types.map(t=>t.toLowerCase())}
   await page.addInitScript(base=>localStorage.setItem('neggydex_base_v1',JSON.stringify({...base,t:Date.now()})),{n:names,ty:types});
   await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'domcontentloaded'});
   await page.waitForSelector('.card');
   for(const width of [390,768,1440])for(const theme of ['light','dark']){
    await page.setViewportSize({width,height:820});
    await page.emulateMedia({colorScheme:theme});
    for(const section of ['dex','calc','team','battle','games','trainer']){
     await page.locator('#t-'+section+(section==='trainer'?',#b-trainer':'')).first().evaluate(b=>b.click());
     await page.locator('#v-'+section+'.on').waitFor();
     await page.evaluate(()=>document.fonts.ready);
     if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))console.warn('Overflow',revision,width,section);
     await page.screenshot({path:path.join(output,[revision,width,theme,section].join('-')+'.jpg'),type:'jpeg',quality:68,timeout:15000});
    }
   }
   console.log(revision,[...errors]);await page.close();
  }
 }finally{await browser?.close();server.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
