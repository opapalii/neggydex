const {test,after}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http'),fs=require('node:fs');const {chromium}=require('playwright');
const server=http.createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');after(()=>server.close());
const mon=id=>({id,name:id===1?'bulbasaur':'ivysaur',height:7,weight:69,stats:['hp','attack','defense','special-attack','special-defense','speed'].map(name=>({base_stat:50,stat:{name}})),types:[{type:{name:'grass'}}],abilities:[],moves:[],sprites:{front_default:null,other:{'official-artwork':{front_default:null}}}});

test('tools keep their first controls reachable across viewport sizes',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    await page.route('https://**/*',route=>route.abort());
    await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
      t:Date.now(),n:Array.from({length:1025},(_,i)=>i?'pokemon'+(i+1):'bulbasaur'),
      ty:Array.from({length:1025},()=>['grass'])
    })));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.card');
    const checkWidth=()=>page.evaluate(()=>document.documentElement.scrollWidth===innerWidth);
    for(const width of [390,768,1440]){
      await page.setViewportSize({width,height:900});
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>appearancePref('appearance',theme),theme);
        const open=async section=>{
          await page.locator('#t-'+section).press('Enter');
          assert.equal(await checkWidth(),true,`${section} @ ${width} ${theme}`);
        };
        await open('dex');
        const search=page.getByRole('searchbox',{name:'Buscar Pokémon'});
        await search.fill('bulbasaur');
        await page.locator('#grid .card').filter({hasText:/bulbasaur/i}).waitFor();
        if(width===390)assert.ok((await search.boundingBox()).y<(await page.locator('#daily').boundingBox()).y);
        await search.clear();
        await open('team');
        const tools=page.locator('.team-tools');
        await tools.locator('summary').press('Enter');
        assert.equal(await tools.getByRole('button',{name:/Importar/}).isVisible(),true);
        await tools.locator('summary').press('Enter');
        if(width===390){
          const firstSlot=await page.locator('#sp0').boundingBox();
          assert.ok(firstSlot.y+firstSlot.height<(await page.locator('#hd .tabs').boundingBox()).y);
        }
        await open('calc');
        const swap=page.getByRole('button',{name:/Intercambiar lados/});
        assert.ok((await page.locator('#d-name').boundingBox()).y<(await swap.boundingBox()).y);
        await page.locator('#a-lv').fill('42');
        await swap.press('Enter');
        assert.equal(await page.locator('#d-lv').inputValue(),'42');
        await open('battle');
        const format=page.getByLabel('Formato',{exact:true});
        await format.selectOption('doubles');
        assert.ok((await page.locator('#bt-go').boundingBox()).y<(await page.locator('#bt-slots').boundingBox()).y);
        await open('games');
        const play=page.locator('#memory-play');
        assert.ok((await play.boundingBox()).y<760);
      }
    }
    await page.locator('#t-battle').press('Enter');
    await page.locator('#bt-mode-pvp').press('Enter');
    await page.locator('#bt-go').press('Enter');
    assert.equal(await page.locator('#lan-panel').isVisible(),true);
  }finally{await browser.close()}
});

test('team edits persist, calculator works and wordle accepts a guess',async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{const p=await b.newPage({viewport:{width:768,height:900},reducedMotion:'reduce'});await p.route('https://**/*',r=>{const match=r.request().url().match(/\/api\/v2\/pokemon\/(\d+)$/);return match?r.fulfill({json:mon(+match[1])}):r.abort()});await p.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n:Array.from({length:1025},(_,i)=>i===0?'bulbasaur':i===1?'ivysaur':'pokemon'+(i+1)),ty:Array.from({length:1025},()=>['grass'])})));await p.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});await p.waitForSelector('.card');await p.locator('#t-team').click();await p.locator('#sp0').fill('bulbasaur');await p.locator('#sp0').press('Enter');await p.locator('#slots .slot:not(.empty)').waitFor();await p.locator('#t-name').fill('Exploración');await p.getByRole('button',{name:'💾 Guardar',exact:true}).click();await p.locator('#sp0').fill('ivysaur');await p.locator('#sp0').press('Enter');await p.waitForFunction(()=>document.querySelector('#slots .nm')?.textContent.toLowerCase()==='ivysaur');await p.getByRole('button',{name:'💾 Guardar',exact:true}).click();await p.reload();await p.waitForSelector('#slots .slot:not(.empty)');assert.equal(await p.locator('#t-name').inputValue(),'Exploración');assert.match(await p.locator('#slots .nm').first().innerText(),/ivysaur/i);await p.locator('#t-calc').click();await p.locator('#mv-pow').fill('80');await p.locator('#mv-pow').dispatchEvent('input');assert.match(await p.locator('#res .big').innerText(),/PS/);await p.locator('#t-games').click();await p.getByRole('button',{name:/Pokéwordle/}).first().click();const key=await p.evaluate(()=>WG.key);await p.keyboard.type(key);await p.keyboard.press('Enter');await p.waitForSelector('#w-end .endc',{timeout:12000});assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('neggydex_games_v1')).w.won),1)}finally{await b.close()}});

test('evolution retry, team order and manual damage input', async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:375,height:812}});
    page.setDefaultTimeout(15000);
    const api = 'https://pokeapi.co/api/v2/';
    const species = (id,name) => ({name,url:api+'pokemon-species/'+id+'/'});
    const chain = {species:species(1,'bulbasaur'),evolves_to:[{
      species:species(2,'ivysaur'),evolution_details:[{trigger:{name:'level-up'},min_level:16}],evolves_to:[]
    }]};
    let attempts = 0;
    await page.route('https://**/*', route => {
      const url = route.request().url();
      if(url.includes('/pokemon-species/')) return route.fulfill({json:{evolution_chain:{url:api+'evolution-chain/1/'}}});
      if(url.includes('/evolution-chain/')) return ++attempts===1 ? route.abort() : route.fulfill({json:{chain}});
      const hit = url.match(/\/pokemon\/(\d+)$/);
      return hit ? route.fulfill({json:mon(+hit[1])}) : route.abort();
    });
    await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
      t:Date.now(),n:Array.from({length:1025},(_,i)=>['bulbasaur','ivysaur'][i]||'pokemon'+i),ty:Array(1025).fill(['grass'])
    })));
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
    await page.locator('.card').first().press('Enter');
    await page.locator('#detail-0 .facts').waitFor();
    await page.getByRole('tab',{name:'Evoluciones'}).click();await page.getByRole('button',{name:'Reintentar evolución'}).click();
    await page.getByText('Nivel 16',{exact:false}).first().waitFor();
    await page.locator('#evo .en').nth(1).press('Enter');
    await page.getByRole('button',{name:'Añadir al equipo'}).click();
    await page.locator('.slot-training summary').click();
    await page.getByLabel('Ataque EV',{exact:true}).fill('252');
    await page.getByLabel('Velocidad EV',{exact:true}).fill('252');
    await page.getByLabel('PS EV',{exact:true}).fill('10');
    await page.getByRole('button',{name:'Aplicar ajustes'}).click();
    await page.getByText('El total de EV supera 510.').waitFor();
    await page.getByLabel('PS EV',{exact:true}).fill('4');
    await page.getByRole('button',{name:'Aplicar ajustes'}).click();
    assert.equal(await page.evaluate(()=>TEAM.m[0].evs.atk),252);
    await page.locator('#t-name').fill('Ruta verde');
    await page.getByRole('button',{name:'Mover a la posición siguiente'}).click();
    await page.reload();
    await page.locator('#t-team').click();
    assert.match(await page.locator('#slots .slot').nth(1).innerText(),/ivysaur/i);
    assert.equal(await page.locator('#t-name').inputValue(),'Ruta verde');
    await page.locator('#t-calc').click();
    await page.locator('#mv-pow').fill('80');
    await page.locator('#res .big').waitFor();
    await page.locator('#mv-pow').fill('');
    assert.match(await page.locator('#res').innerText(),/potencia mayor/);
  } finally {await browser.close()}
});

test('Enter commits one team move while its type is still loading', async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    await page.route('https://**/*', route => route.abort());
    await page.route('**/api/v2/pokemon/1', route => route.fulfill({json:mon(1)}));
    await page.addInitScript(() => localStorage.setItem('neggydex_base_v1', JSON.stringify({
      t:Date.now(), n:Array(1025).fill('bulbasaur'), ty:Array(1025).fill(['grass'])
    })));
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.locator('#t-team').click();
    await page.evaluate(async () => {
      TEAM.m[0] = {id:1,mv:[]};
      await renderTeam();
      MOVES = [{slug:'tackle',n:'Placaje',k:'placaje'}];
      const fetchData = window.fetch;
      window.moveReads = 0;
      const gate = new Promise(resolve => {window.releaseMove = resolve});
      window.fetch = async (...args) => {
        if (args[0] !== API+'move/tackle') return fetchData(...args);
        window.moveReads++;
        await gate;
        return Response.json({type:{name:'normal'},damage_class:{name:'physical'}});
      };
    });
    const input = page.locator('#sm0');
    await input.fill('Placaje');
    await input.press('Enter');
    assert.equal(await page.evaluate(() => window.moveReads), 1);
    await page.evaluate(() => window.releaseMove());
    await page.locator('#slots .mlist .mn').waitFor();
    assert.deepEqual(await page.evaluate(() => TEAM.m[0].mv.map(m => m.slug)), ['tackle']);
  } finally {await browser.close()}
});
