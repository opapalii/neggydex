const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {chromium}=require('playwright');
const server=http.createServer(require('../lan/assets.cjs')).listen(0,'127.0.0.1');
after(()=>server.close());

test('Pokédex move learning filters use official methods, generations and games',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce'});
    const api='https://pokeapi.co/api/v2/';
    const details=(method,group,level=0,id=1)=>({move_learn_method:{name:method},version_group:{name:group,url:`${api}version-group/${id}/`},level_learned_at:level});
    const pokemon={id:1,name:'bulbasaur',height:7,weight:69,
      stats:['hp','attack','defense','special-attack','special-defense','speed'].map(name=>({base_stat:50,stat:{name}})),
      types:[{type:{name:'grass'}}],abilities:[],sprites:{front_default:null},
      moves:[
        {move:{name:'tackle'},version_group_details:[details('level-up','red-blue',1)]},
        {move:{name:'thunder-wave'},version_group_details:[details('machine','scarlet-violet',0,25)]},
        {move:{name:'body-slam'},version_group_details:[details('tutor','emerald',0,6)]},
        {move:{name:'double-edge'},version_group_details:[details('egg','crystal',0,3)]}
      ]};
    const groups={
      1:{name:'red-blue',generation:1},
      3:{name:'crystal',generation:2},
      6:{name:'emerald',generation:3},
      25:{name:'scarlet-violet',generation:9}
    };
    await page.route('https://**/*',route=>{
      const url=route.request().url();
      const vg=url.match(/\/version-group\/(\d+)\/?$/);
      if(vg&&groups[vg[1]]){
        const group=groups[vg[1]];
        return route.fulfill({json:{name:group.name,generation:{name:`generation-${group.generation}`,url:`${api}generation/${group.generation}/`}}});
      }
      if(/\/api\/v2\/pokemon\/1\/?$/.test(url))return route.fulfill({json:pokemon});
      if(url.includes('/pokemon-species/1'))return route.fulfill({json:{evolution_chain:{url:api+'evolution-chain/1/'}}});
      if(url.includes('/evolution-chain/'))return route.fulfill({json:{chain:{species:{name:'bulbasaur',url:api+'pokemon-species/1/'},evolves_to:[]}}});
      return route.abort();
    });
    await page.addInitScript(()=>localStorage.setItem('neggydex_base_v1',JSON.stringify({
      t:Date.now(),n:Array.from({length:1025},(_,i)=>i?'pokemon'+(i+1):'bulbasaur'),ty:Array.from({length:1025},()=>['grass'])
    })));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.card');
    await page.locator('.card').first().press('Enter');
    assert.equal(await page.locator('#md').evaluate(el=>getComputedStyle(el).borderTopWidth),'4px');
    await page.getByRole('tab',{name:'Movimientos'}).click();await page.locator('#learnset summary').click();
    await page.locator('.learn-moves li').first().waitFor();
    assert.equal(await page.locator('.learn-moves li').count(),4);
    const listed=await page.locator('.learn-moves').innerText();
    for(const method of ['Nivel','MT','Tutor','Crianza'])assert.match(listed,new RegExp(method));
    await page.locator('#learn-generation').selectOption('1');
    await page.locator('#learn-game').selectOption('red-blue');
    assert.equal(await page.locator('.learn-moves li').count(),1);
    assert.match(await page.locator('.learn-moves').innerText(),/Tackle/);
    await page.locator('.learn-method[data-method="machine"]').click();
    assert.match(await page.locator('.learn-moves').innerText(),/No hay movimientos/);
    await page.locator('#learn-generation').selectOption('9');
    await page.locator('.learn-method[data-method="machine"]').click();
    await page.locator('#learn-game').selectOption('scarlet-violet');
    assert.match(await page.locator('.learn-moves').innerText(),/Thunder Wave/);
    assert.match(await page.locator('#learn-game').innerText(),/Escarlata y Púrpura/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }finally{await browser.close()}
});
