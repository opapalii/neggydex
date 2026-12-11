const test=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {mkdirSync}=require('node:fs');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');
const {setup,start,individual,quiet,names,password}=require('./helpers/ranked-fixture.cjs');

const statNames=['hp','attack','defense','special-attack','special-defense','speed'];
const types={445:['dragon','ground'],51:['ground'],450:['ground'],129:['water'],349:['water'],298:['normal','fairy']};
const moveData={earthquake:['Terremoto','ground','physical',100],splash:['Salpicadura','normal','status',null]};
const draft=team=>[...team.map(({moves,...member})=>({...member,mv:moves.map(slug=>{
  const [n,t,c,p]=moveData[slug];return {slug,n,t,c,p,pp:20,a:100};
})})),null,null,null];

async function openPage(browser,root,{width,theme,trainer}){
  const page=await browser.newPage({viewport:{width,height:width<500?860:980},reducedMotion:'reduce'});
  page.setDefaultTimeout(13_000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname.startsWith('/api/trainer/')){
      const headers=await request.allHeaders();
      const cors={'access-control-allow-origin':root,'access-control-allow-headers':'authorization,content-type',
        'access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
      const response=await fetch(root+url.pathname+url.search,{method:request.method(),headers:{
        origin:root,'x-forwarded-proto':'https',...(headers.authorization?{authorization:headers.authorization}:{}),
        ...(headers['content-type']?{'content-type':headers['content-type']}:{})},body:request.postData()??undefined});
      return route.fulfill({status:response.status,headers:cors,body:await response.text(),contentType:'application/json'});
    }
    const pokemon=/\/api\/v2\/pokemon\/(\d+)\/?$/.exec(url.pathname);
    if(pokemon){
      const id=Number(pokemon[1]);
      return route.fulfill({json:{id,name:names[id]??'pokemon'+id,types:(types[id]??['normal']).map(name=>({type:{name}})),
        stats:statNames.map(name=>({stat:{name},base_stat:70})),abilities:[],moves:[],sprites:{},is_default:true}});
    }
    return route.abort();
  });
  await page.addInitScript(({names,types})=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
    n:Array.from({length:1025},(_,i)=>names[i+1]??'pokemon'+(i+1)),
    ty:Array.from({length:1025},(_,i)=>types[i+1]??['normal'])})),{names,types});
  await page.goto(root+'/#/ranked',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Ranked',exact:true}).waitFor();
  await page.evaluate(theme=>{appearancePref('appearance',theme);PREF.battleSpeed='instant'},theme);
  await page.getByRole('button',{name:'Ir a mi cuenta'}).click();
  await page.locator('#trainer-login-name').fill(trainer);
  await page.locator('#trainer-login-password').fill(password);
  await page.locator('#trainer-login-form').getByRole('button',{name:'Entrar en mi cuenta',exact:true}).click();
  await page.getByRole('button',{name:'Clasificación Ranked'}).click();
  await page.getByRole('button',{name:'Preparar equipo'}).waitFor();
  return {page,errors};
}

async function enterQueue(page,alias){
  await page.getByRole('button',{name:'Preparar equipo'}).click();
  await page.getByLabel('Importar equipo',{exact:true}).selectOption('ranked-team');
  await page.locator('#bt-slots .slot:not(.empty)').first().waitFor();
  await page.getByLabel('Alias de entrenador').fill(alias);
  await page.getByRole('button',{name:'Conectar online'}).click();
  await page.getByRole('button',{name:'Buscar combate Ranked'}).click();
}
async function preview(page){
  const choices=page.locator('.competitive-roster .sw');
  await choices.first().waitFor();
  for(const index of [0,1,2])await choices.nth(index).press('Enter');
  await page.getByRole('button',{name:'Confirmar equipo'}).press('Enter');
}

test('two browser clients play Ranked, see promotion, and revisit visual leaderboards',async t=>{
  const {root,store,trainers,request}=await setup(t,{serve,origin:req=>'http://'+req.headers.host});
  const [red,blue]=trainers;
  for(const [index,trainer] of trainers.entries()){
    const response=await request('library',trainer,'POST',{version:0,favorites:[],
      teams:[{id:'ranked-team',name:'Equipo Ranked',m:draft(index?quiet:individual)}]});
    assert.equal(response.status,200);
  }
  const [silver,gold,cobalt,master]=[1268,1532,1876,2180];
  for(const [id,alias,rating] of [[red.account.userId,'Costa',1098],[blue.account.userId,'Sierra',1098],
    ['fixture1-01','Nácar',silver],['fixture2-02','Ámbar',gold],['fixture3-03','Centella',cobalt],['fixture4-04','Faro',master]]){
    const stats={rating,peak:rating,matches:12,wins:8,losses:4,draws:0};
    await store.create({id:'rating:'+id,pk:'ranked:circuito',type:'ranked-rating',alias,individual:stats,
      ...(id.startsWith('fixture')?{vgc:{...stats,rating:rating-80}}:{}),overall:Math.round((rating+(id.startsWith('fixture')?rating-80:1000))/2)});
  }
  await store.create({id:'previous-ranked',pk:'ranked:circuito',type:'ranked-result',ladder:'individual',
    players:[red.account.userId,'fixture1-01'],winner:1,reason:'played',turns:9,at:start+4000,historyKey:String(start+4000).padStart(16,'0')+'previous-ranked',
    entries:[{before:1110,after:1098,status:'rated'},{before:1256,after:1268,status:'rated'}]});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const [left,right]=await Promise.all([
    openPage(browser,root,{width:1440,theme:'dark',trainer:'costa'}),
    openPage(browser,root,{width:390,theme:'light',trainer:'sierra'})
  ]);
  const a=left.page,b=right.page;
  await enterQueue(a,'Costa');
  await a.getByText('Buscando Ranked · ±100 ELO').waitFor();
  await enterQueue(b,'Sierra');
  await Promise.all([preview(a),preview(b)]);
  for(let turn=0;turn<3;turn++){
    await Promise.all([a.locator('#bt-ctl .mc').filter({hasText:'Earthquake'}).press('Enter'),
      b.locator('#bt-ctl .mc').filter({hasText:'Splash'}).press('Enter')]);
    if(turn<2)await b.locator('#bt-ctl .sw').filter({hasText:turn===0?'Feebas':'Azurill'}).press('Enter');
  }
  await a.getByText('Ascenso · Plata III').waitFor();
  await b.locator('#bt-res .ranked-result').getByText('-16 ELO',{exact:false}).waitFor();
  const capture=process.env.RANKED_CAPTURE_DIR;
  if(capture){
    mkdirSync(capture,{recursive:true});
    await a.locator('#bt-res .rc').screenshot({path:join(capture,'ascenso.jpg'),type:'jpeg',quality:90});
  }
  await a.getByRole('button',{name:'Ver clasificación'}).click();
  await b.getByRole('button',{name:'Ver clasificación'}).click();
  await a.locator('#ranked-history').getByText('Victoria · Individual').waitFor();
  await b.locator('#ranked-history').getByText('Derrota · Individual').waitFor();
  for(const [page,width] of [[a,1440],[b,390]]){
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>{appearancePref('appearance',theme);window.scrollTo(0,0)},theme);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(capture){
        const viewport=page.viewportSize();
        if(width<500)await page.setViewportSize({width,height:await page.evaluate(()=>document.documentElement.scrollHeight)});
        await page.screenshot({path:join(capture,`${width}-${theme}.jpg`),type:'jpeg',quality:88,fullPage:true,animations:'disabled'});
        await page.setViewportSize(viewport);
      }
    }
  }
  await a.getByRole('button',{name:'VGC',exact:true}).click();
  await a.locator('#ranked-format').filter({hasText:'VGC 4v4 · Regulación I (SV)'}).waitFor();
  await a.getByRole('button',{name:'General',exact:true}).click();
  await a.locator('#ranked-prepare').waitFor({state:'hidden'});
  assert.deepEqual([...left.errors,...right.errors],[]);
});
