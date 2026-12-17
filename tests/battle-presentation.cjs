const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {once}=require('node:events');
const {existsSync,mkdirSync}=require('node:fs');
const {join,basename}=require('node:path');
const serve=require('../lan/assets.cjs');

const species={
  3:['venusaur',['grass','poison']],
  6:['charizard',['fire','flying']],
  25:['pikachu',['electric']],
  26:['raichu',['electric']],
  130:['gyarados',['water','flying']]
};
const capture=process.env.BATTLE_CAPTURE_DIR;
const sprites=process.env.BATTLE_SPRITE_DIR;

test('Offline doubles play in order, lock input during effects and respect local speed and motion',async t=>{
  const server=createServer(serve).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  if(capture)mkdirSync(capture,{recursive:true});
  for(const [width,theme] of capture?[[1350,'dark'],[1350,'light'],[390,'dark'],[390,'light']]:[[390,'light']]){
    const page=await browser.newPage({viewport:{width,height:width>500?1050:capture?1240:844}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',route=>{
      const url=new URL(route.request().url()),file=basename(url.pathname);
      const sprite=sprites&&join(sprites,(url.pathname.includes('-back/')?'back-':'')+file);
      if(!capture&&!sprites&&url.pathname.includes('/sprites/')&&/\.(gif|png)$/.test(file)){
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"/>'});
      }
      return sprite&&existsSync(sprite)?route.fulfill({path:sprite}):route.abort();
    });
    await page.addInitScript(species=>{
      localStorage.setItem('neggydex_base_v1',JSON.stringify({
        t:Date.now(),n:Array.from({length:1025},(_,i)=>species[i+1]?.[0]||'pokemon'+(i+1)),
        ty:Array.from({length:1025},(_,i)=>species[i+1]?.[1]||['normal'])
      }));
    },species);
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
    await page.locator('#t-battle').click();
    await page.evaluate(({species,theme})=>{
      appearancePref('appearance',theme);
      const move=(slug,n,t,p,tg='selected-pokemon',extra={})=>({
        slug,n,t,c:'special',p,tg,pp:12,max:12,a:100,pr:0,crit:0,st:[],...extra
      });
      const protect=move('protect','Protección','normal',0,'user',{pr:4,c:'status',a:null});
      const fire=move('flamethrower','Lanzallamas','fire',95,'selected-pokemon',{desc:'Lanza una potente llamarada contra el objetivo.'});
      const bolt=move('thunderbolt','Rayo','electric',90);
      const surf=move('surf','Surf','water',95,'all-other-pokemon');
      const claw=move('dragon-claw','Garra Dragón','dragon',80,'selected-pokemon',{c:'physical'});
      const shadow=move('shadow-ball','Bola Sombra','ghost',80);
      const quake=move('earthquake','Terremoto','ground',100,'all-other-pokemon',{c:'physical'});
      const stats={atk:100,def:90,spa:100,spd:95};
      const make=(id,name,hp,spe,mv,extra={})=>({
        id,key:species[id][0],name,types:species[id][1],hp,maxHp:hp,st:{...stats,spe,...extra},mv,
        lv:50,stg:zeroStages(),fainted:false,status:null,tx:1
      });
      const team={
        6:make(6,'Charizard',140,230,[fire,move('air-slash','Tajo Aéreo','flying',75),claw,protect]),
        26:make(26,'Raichu',170,215,[bolt,shadow,quake,protect]),
        25:make(25,'Pikachu',145,240,[{...bolt,p:500},protect],{spa:220}),
        130:make(130,'Gyarados',290,205,[surf],{spa:170,spd:240}),
        3:make(3,'Venusaur',120,84,[move('solar-beam','Rayo Solar','grass',95)])
      };
      team[6].hp=19;team[3].hp=12;
      BD.plan=async()=>[130,3].map(id=>({id,slugs:team[id].mv.map(m=>m.slug)}));
      BD.mon=async id=>structuredClone(team[id]);
      BT.team=[6,26,25].map(id=>({id,mv:team[id].mv}));
      BT.diff='hard';
      UI.intro=async()=>{};
      B.fast=true;PREF.battleSpeed='fast';
      btRender();
    },{species,theme});
    await page.getByLabel('Formato').selectOption('doubles');
    await page.locator('#bt-go').click();
    const controls=page.locator('#bt-ctl'),move=name=>controls.locator('.mc').filter({hasText:name});
    const save=async(name,area=page.locator('#bt-game'))=>{
      if(!capture)return;
      await area.screenshot({path:join(capture,`${width}-${theme}-${name}.jpg`),type:'jpeg',quality:84,animations:name==='ataque'?'allow':'disabled'});
    };
    await move('Lanzallamas').waitFor();
    assert.equal(await controls.locator('.mc').count(),4);
    assert.equal(await page.locator('#ar .bsp').count(),4);
    if(!capture){
      await page.locator('#ar .bsp img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
      for(const size of [1366,768,320,390]){
        await page.setViewportSize({width:size,height:844});
        const clear=await page.locator('#ar').evaluate(field=>{
          const boxes=selector=>Array.from(field.querySelectorAll(selector),el=>el.getBoundingClientRect());
          const hud=boxes('.hud'),sprites=boxes('.bsp img');
          return sprites.every((s,i)=>s.width>0&&s.height>0&&[...hud,...sprites.slice(i+1)].every(r=>
            s.bottom<=r.top||s.top>=r.bottom||s.left>=r.right||s.right<=r.left));
        });
        assert.ok(clear,'Los marcadores y los cuatro sprites deben quedar separados a '+size+' px');
      }
    }
    await save('acciones');
    await move('Lanzallamas').click();
    await controls.getByText('Venusaur · Rival · 2').waitFor();
    await save('objetivos');
    await controls.getByText('Venusaur · Rival · 2').click();
    await move('Rayo').click();
    await controls.getByText('Gyarados · Rival · 1').click();
    await page.locator('#b-fx .fxe').first().waitFor();
    assert.equal(await controls.locator('.mc,.sw').count(),0);
    assert.match(await page.locator('#bt-log').textContent(),/usó Lanzallamas/);
    if(width>500)await save('ataque',page.locator('#ar'));
    await controls.locator('.sw:enabled').filter({hasText:'Pikachu'}).waitFor();
    assert.equal(await controls.locator('.sw:enabled').count(),1);
    await save('sustituto');
    await controls.locator('.sw:enabled').click();
    await page.getByLabel('Velocidad',{exact:true}).selectOption('instant');
    await page.getByLabel('Movimiento reducido',{exact:true}).check();
    await move('Rayo').click();
    await controls.getByText('Gyarados · Rival · 1').click();
    await move('Protección').click();
    await page.getByRole('heading',{name:'VICTORIA',exact:true}).waitFor();
    assert.match(await page.locator('#bt-log').textContent(),/Charizard se ha debilitado.*Pikachu.*Victoria/s);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    if(width<500)await save('victoria',page.locator('#bt-res'));
    await page.close();
  }
});
