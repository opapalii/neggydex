const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
const {readFileSync}=require('node:fs');

const species={
  6:['charizard',['fire','flying']],
  25:['pikachu',['electric']],
  26:['raichu',['electric']],
  130:['gyarados',['water','flying']]
};
const moves={
  tackle:{type:'normal',category:'physical',power:40,pp:35},
  thunderbolt:{type:'electric',category:'special',power:90,pp:15},
  'quick-attack':{type:'normal',category:'physical',power:40,pp:30}
};
const files=['index.html','battle.js','lan/client.js','lan/peer.mjs','lan/session.mjs','lan/teams.mjs'];
function fixture(route) {
  const url=new URL(route.request().url()), file=url.pathname.slice(1)||'index.html';
  if(url.origin==='https://neggy.test' && files.includes(file)) {
    return route.fulfill({contentType:file.endsWith('html')?'text/html':'text/javascript',body:readFileSync(file)});
  }
  if(url.origin==='https://neggy.test'&&file==='assets/silkscreen.ttf'){
    return route.fulfill({contentType:'font/ttf',body:readFileSync(file)});
  }
  if(url.origin==='https://neggy.test'&&file==='assets/marea.css'){
    return route.fulfill({contentType:'text/css',body:readFileSync(file)});
  }
  if(url.pathname==='/api/trainer/auth/status'){
    return route.fulfill({headers:{'access-control-allow-origin':'https://neggy.test'},json:{available:false,registrationEnabled:false}});
  }
  if(url.hostname==='beta.pokeapi.co') {
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type'};
    return route.fulfill({headers,json:{data:{a:[],b:[],c:[]}}});
  }
  if(url.hostname!=='pokeapi.co') return route.abort();
  if(file==='api/v2/move') return route.fulfill({json:{results:Object.keys(moves).map(name=>({name}))}});
  const move=file.match(/^api\/v2\/move\/(.+)$/)?.[1];
  if(moves[move]) {
    const {type,category,power,pp}=moves[move];
    return route.fulfill({json:{name:move,type:{name:type},damage_class:{name:category},power,pp,accuracy:100}});
  }
  const id=Number(file.match(/^api\/v2\/pokemon\/(\d+)$/)?.[1]);
  if(!id) return route.fulfill({status:404,headers:{'access-control-allow-origin':'*'}});
  const [name,types]=species[id]||['pokemon'+id,['normal']];
  const stats=['hp','attack','defense','special-attack','special-defense','speed']
    .map(name=>({base_stat:id===25||id===26?95:50,stat:{name}}));
  const learnset=types.includes('electric')?Object.keys(moves):['tackle'];
  return route.fulfill({json:{id,name,height:10,weight:100,stats,types:types.map(name=>({type:{name}})),moves:learnset.map(name=>({move:{name}})),abilities:[]}});
}
const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
const clickAttack=(page,name)=>page.locator('#bt-ctl .mc').filter({hasText:name}).press('Enter');

test('shared battle screen completes a custom WebRTC match and handles disconnects and AI',async()=>{
  const launch=()=>process.env.FIREFOX_PATH
    ? firefox.launch({channel:'moz-firefox',executablePath:process.env.FIREFOX_PATH})
    : chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const browsers=[];
  let host,guest;
  try {
    browsers.push(await launch());browsers.push(await launch());
    [host,guest]=await Promise.all(browsers.map((b,i)=>b.newPage({reducedMotion:i?'reduce':'no-preference',viewport:{width:i?390:1100,height:850}})));
    const errors=[];
    for(const [page,name] of [[host,'Rojo'],[guest,'Azul']]) {
      page.setDefaultTimeout(10000);
      page.on('pageerror',err=>errors.push(err.message));
      await page.route('**/*',fixture);
      await page.addInitScript(species=>{
        if(location.origin!=='https://neggy.test') return;
        localStorage.setItem('neggydex_base_v1',JSON.stringify({
          t:Date.now(),n:Array.from({length:1025},(_,i)=>species[i+1]?.[0]||'pokemon'+(i+1)),
          ty:Array.from({length:1025},(_,i)=>species[i+1]?.[1]||['normal'])
        }));
      },species);
      await page.goto('https://neggy.test/');
      await page.evaluate(()=>{PREF.battleStill=true;PREF.battleSpeed='instant'});
      await page.waitForFunction(()=>MOVESB.length===3);
      await page.locator('#t-team').click();
      const team=page===host?['pikachu','raichu']:['gyarados','charizard'];
      for(const [i,mon] of team.entries()) {
        const pokemon=page.locator('#sp'+i), move=page.locator('#sm'+i);
        await pokemon.fill(mon);
        await pokemon.press('Enter');
        await move.fill(page===host?'thunderbolt':'tackle');
        await move.press('Enter');
        await page.locator('#slots .slot').nth(i).locator('.mlist .mn').waitFor();
      }
      await page.locator('#t-name').fill(name);
      await click(page,'💾 Guardar');
      await page.locator('#t-battle').click();
      assert.equal(await page.locator('#bt-difficulty').isVisible(),true);
      await page.locator('#bt-mode-pvp').click();
      assert.equal(await page.locator('#bt-difficulty').isVisible(),false);
      assert.equal(await page.locator('#t-lan').count(),0);
      assert.equal(await page.locator('#bt-slots .slot').count(),6);
      if(page===host) {
        await click(page,'🎲 Aleatorio');
        await page.waitForFunction(()=>document.querySelectorAll('#bt-slots .slot:not(.empty)').length===6);
      }
      await page.getByLabel('Importar equipo').selectOption({label:name});
      await page.waitForFunction(()=>document.querySelectorAll('#bt-slots .slot:not(.empty)').length===2);
      await page.locator('#bt-slots .nm').first().filter({hasText:page===host?'Pikachu':'Gyarados'}).waitFor();
      if(page===host) {
        await page.locator('#bm0').fill('quick attack');
        await page.locator('#bm0').press('Enter');
        await page.locator('#bt-slots .slot').first().locator('.mlist').getByText(/^Quick Attack$/i).waitFor();
      }
      await page.locator('#bt-slots .itsel').first().selectOption(page===host?'lifeorb':'focussash');
      await page.locator('#bt-go').click();
      await page.getByLabel('Alias de entrenador').fill(name);
      await click(page,page===host?'Crear desafío':'Aceptar desafío');
    }
    await guest.locator('#lan-in').fill('incorrecto');
    await guest.locator('#lan-apply').click();
    await guest.getByText(/oferta inválido/).waitFor();
    await host.locator('#lan-out').waitFor();
    const offer=await host.locator('#lan-out').inputValue();
    await guest.locator('#lan-in').fill(offer);
    await guest.locator('#lan-apply').click();
    await guest.locator('#lan-out').waitFor();
    await host.locator('#lan-in').fill(offer);
    await host.locator('#lan-apply').click();
    await host.getByText(/respuesta inválido/).waitFor();
    await host.locator('#lan-in').fill(await guest.locator('#lan-out').inputValue());
    await host.locator('#lan-apply').click();
    await host.getByText('Azul · Eligiendo equipo').waitFor();

    async function start() {
      for(const page of [host,guest]) {
        await page.locator('#bt-go').click();
        await page.getByRole('button',{name:'Editar equipo',exact:true}).waitFor();
      }
      await click(host,'Iniciar partida');
      await Promise.all([host,guest].map(page=>page.locator('#bt-ctl .bm').first().waitFor()));
    }
    async function turn(number,ownMove) {
      await ownMove();
      await host.getByText('Esperando al rival…').waitFor();
      await guest.keyboard.press('a');
      await clickAttack(guest,'Tackle');
      await Promise.all([host,guest].map(page=>page.locator('#b-turn').filter({hasText:'Turno '+number}).waitFor()));
    }
    const attack=async(page,move)=>{
      await page.keyboard.press('a');
      await clickAttack(page,move);
    };
    await start();
    assert.equal(await guest.locator('#ar').count(),1);
    assert.match(await host.locator('#b-hp .lv').innerText(),/Vidasfera/);
    async function motion(value) {
      await host.getByLabel('Velocidad',{exact:true}).selectOption(value);
      await host.getByLabel('Movimiento reducido',{exact:true}).setChecked(value==='instant');
    }
    await motion('fast');
    await host.waitForFunction(()=>B.fast && !UI.still());
    await host.evaluate(()=>{
      const layer=document.querySelector('#b-fx');
      const observer=new MutationObserver(records=>{
        if(records.some(record=>[...record.addedNodes].some(node=>node.classList?.contains('fxe')))) {
          layer.dataset.animated='true';
          observer.disconnect();
        }
      });
      observer.observe(layer,{childList:true});
    });
    await turn(2,async()=>{
      await attack(host,'Thunderbolt');
      await host.locator('#lan-chat summary').click();
      await host.getByLabel('Mensaje al rival').fill('Tu turno');
      await host.getByLabel('Mensaje al rival').press('Enter');
      await guest.locator('#lan-unread').filter({hasText:'(1)'}).waitFor();
      await guest.locator('#lan-chat summary').click();
      assert.match(await guest.locator('#lan-messages').innerText(),/Rojo · Tu turno/);
      await host.locator('#lan-chat summary').click();
      await guest.locator('#lan-chat summary').click();
    });
    assert.equal(await host.locator('#b-fx').getAttribute('data-animated'),'true');
    await motion('instant');
    assert.match(await guest.locator('#bt-log').textContent(),/Banda Focus/);
    assert.match(await host.locator('#bt-log').textContent(),/Vidasfera/);
    assert.equal(await guest.locator('#b-hp .ht').textContent(),'1/136 PS · 1%');

    await turn(3,async()=>{
      await host.locator('#bt-ctl .menu .bm').nth(1).click();
      await host.locator('#bt-ctl .sw').filter({hasText:'Raichu'}).click();
    });
    assert.match(await guest.locator('#b-he .nm').textContent(),/^raichu rival$/i);
    await attack(host,'Thunderbolt');
    await host.getByRole('button',{name:'Cancelar selección',exact:true}).waitFor();
    await attack(guest,'Tackle');
    await guest.getByText('Elige un sustituto para', {exact:false}).waitFor();
    await guest.locator('#bt-ctl .sw:enabled').filter({hasText:'Charizard'}).click();
    await guest.locator('#b-turn').filter({hasText:'Turno 4'}).waitFor();
    assert.match(await guest.locator('#b-hp .nm').textContent(),/^charizard$/i);
    await attack(host,'Thunderbolt');
    await host.getByRole('button',{name:'Cancelar selección',exact:true}).waitFor();
    await guest.getByRole('button',{name:/Ataques/}).click();
    await clickAttack(guest,'Tackle');
    await host.getByRole('heading',{name:'VICTORIA',exact:true}).waitFor();
    await guest.getByRole('heading',{name:'DERROTA',exact:true}).waitFor();
    assert.equal(await host.evaluate(()=>Math.ceil(B.p.team[B.p.i].hp/B.p.team[B.p.i].maxHp*100)),await guest.evaluate(()=>B.a.team[B.a.i].hp));
    assert.deepEqual(errors,[]);

    await click(guest,'Volver al lobby');
    await host.getByText('Azul · Eligiendo equipo').waitFor();
    await start();
    await host.locator('#bt-ctl .bm').first().waitFor();
    await host.close();
    await guest.getByRole('heading',{name:'VICTORIA',exact:true}).waitFor();
    await guest.locator('#bt-res').getByText('El rival se ha desconectado.',{exact:true}).waitFor();
    await click(guest,'Volver al menú');
    await guest.locator('#bt-prep').waitFor();
    assert.equal(await guest.locator('#bt-team').evaluate(el=>el.inert),false);
    assert.equal(await guest.locator('#bt-slots .slot:not(.empty)').count(),2);

    await guest.locator('#bt-mode-ai').click();
    await guest.getByRole('button',{name:/Fácil/}).click();
    await guest.locator('#bt-go').click();
    if(await guest.getByRole('button',{name:/Saltar/}).isVisible())await guest.getByRole('button',{name:/Saltar/}).click({force:true});
    await guest.locator('#bt-ctl .bm').first().waitFor();
    await attack(guest,'Tackle');
    await guest.locator('#b-turn').filter({hasText:'Turno 2'}).waitFor();
    guest.once('dialog',dialog=>dialog.accept());
    await click(guest,'🏳️ Rendirse');
    await guest.getByRole('heading',{name:'DERROTA',exact:true}).waitFor();
    await click(guest,'Volver al menú');
    assert.equal(await guest.locator('#bt-difficulty').isVisible(),true);
    assert.deepEqual(errors,[]);
  } catch(e) {
    for(const page of [host,guest]) {
      if(page && !page.isClosed()) console.error(await page.locator('#lan-status,#lan-error,#bt-feed,#bt-err').allTextContents());
    }
    throw e;
  } finally {await Promise.all(browsers.map(b=>b.close()))}
});
