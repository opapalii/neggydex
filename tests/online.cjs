const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {WebSocket}=require('ws');
const {chromium}=require('playwright');
const serve=require('../lan/assets.cjs');

const names={25:'pikachu',26:'raichu',130:'gyarados'};
const attacks={
  thunderbolt:['electric','special',90,'Rayo'],
  tackle:['normal','physical',40,'Placaje']
};
async function pokeFixture(url) {
  const [,kind,key]=new URL(url).pathname.match(/\/api\/v2\/(pokemon|move)\/([^/]+)$/)||[];
  if(kind==='pokemon' && names[key]) {
    const types=key==='130'?['water','flying']:['electric'];
    const stats=['hp','attack','defense','special-attack','special-defense','speed']
      .map(name=>({stat:{name},base_stat:key==='130'?50:95}));
    return Response.json({id:Number(key),is_default:true,name:names[key],types:types.map(name=>({type:{name}})),stats});
  }
  if(kind==='move' && attacks[key]) {
    const [type,category,power,name]=attacks[key];
    return Response.json({name:key,type:{name:type},damage_class:{name:category},power,pp:15,accuracy:100,names:[{name,language:{name:'es'}}]});
  }
  return new Response(null,{status:404});
}
const red=[{id:25,moves:['thunderbolt'],item:'lifeorb',hp:99999},...Array(5).fill({id:26,moves:['tackle']})];
const blue=[{id:130,moves:['tackle'],item:'focussash'}];
const origin='https://neggy.dev';
async function setup(t,opts={}) {
  const [{createOnlineServer},{createTeamLoader}]=await Promise.all([import('../online/server.mjs'),import('../online/data.mjs')]);
  const server=createOnlineServer({prepareTeam:createTeamLoader(pokeFixture),...opts}).listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  return '127.0.0.1:'+server.address().port;
}
async function trainer(t,host,name,resume=false) {
  const ws=new WebSocket('ws://'+host+'/ws',{origin});
  t.after(()=>ws.terminate());
  const inbox=[];
  ws.on('message',data=>inbox.push(JSON.parse(data)));
  await once(ws,'open');
  async function take(type,predicate=()=>true) {
    for(let i=0;i<200;i++) {
      const index=inbox.findIndex(m=>m.type===type && predicate(m));
      if(index!==-1) return inbox.splice(0,index+1).at(-1);
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    assert.fail(name+' esperaba '+type+' · '+inbox.map(m=>m.type+(m.type==='error'?' '+m.message:'')).join(', '));
  }
  const send=(type,fields={})=>ws.send(JSON.stringify({type,...fields}));
  if(name) {send('hello',{name,resume});await take('directory')}
  return {ws,send,take};
}
async function startRoom(host,guest,left,right) {
  const room=left.room;
  assert.equal(right.room,room);
  host.send('ready',{room,ready:true,team:red});
  await host.take('state',s=>s.match===null && s.players[0].ready);
  guest.send('ready',{room,ready:true,team:blue});
  await guest.take('state',s=>s.match===null && s.players.every(p=>p.ready));
  host.send('start',{room,rival:right.id});
  const match=await host.take('state',s=>s.match?.state.turn===0);
  await guest.take('state',s=>s.match?.id===match.match.id);
  return match;
}
async function turn(host,guest,room,match,turn,duplicate=false) {
  const action={room,match:match.id,turn,kind:'move',index:0};
  host.send('action',action);
  await host.take('state',s=>s.match?.state.turn===turn && s.match.submitted);
  if(duplicate) {
    host.send('action',action);
    assert.match((await host.take('error')).message,/Ya elegiste/);
    const waiting=await guest.take('state',s=>s.match?.state.turn===turn);
    assert.equal(waiting.match.submitted,false);
  }
  guest.send('action',action);
  const a=await host.take('state',s=>s.match?.state.turn===turn+1);
  const b=await guest.take('state',s=>s.match?.state.turn===turn+1);
  assert.equal(a.match.state.over,b.match.state.over);
  for(const [owner,rival,side] of [[a,b,'p'],[b,a,'a']]){
    const own=owner.match.state[side],visible=rival.match.state[side];
    assert.equal(visible.team[own.i].hp,Math.ceil(own.team[own.i].hp/own.team[own.i].maxHp*100));
    assert.deepEqual(visible.team[own.i].mv,[]);
    assert.equal(visible.team[own.i].item,undefined);
    assert.equal(visible.team[own.i].st,undefined);
  }
  return a.match;
}
async function denied(host,requestOrigin) {
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket('ws://'+host+'/ws',{origin:requestOrigin});
    ws.once('unexpected-response',(req,res)=>{req.destroy();resolve(res.statusCode)});
    ws.once('error',reject);
    ws.once('open',()=>{ws.close();reject(Error('Se esperaba denegar la conexión.'))});
  });
}

test('online WebSocket challenges, private rooms, simultaneous battles and rematches',async t=>{
  const host=await setup(t);
  assert.deepEqual(await fetch('http://'+host+'/health').then(res=>res.json()),{status:'ok'});
  assert.equal(await denied(host,'https://otro.example'),403);
  const a=await trainer(t,host,'Rojo'), b=await trainer(t,host,'Azul');
  const c=await trainer(t,host,'Verde'), d=await trainer(t,host,'Amarillo');
  await trainer(t,host,'Blanco');
  assert.equal(await denied(host,origin),429);
  const target=(await a.take('directory',m=>m.players.some(p=>p.name==='Azul'))).players.find(p=>p.name==='Azul');
  a.send('challenge',{to:target.id});
  const invite=(await b.take('directory',m=>m.invites.length>0)).invites[0];
  b.send('reply',{from:invite.id,accept:false});
  assert.match((await a.take('notice')).message,/rechazó/);
  a.send('challenge',{to:target.id});
  await b.take('directory',m=>m.invites.some(p=>p.id===invite.id));
  b.send('reply',{from:invite.id,accept:true});
  const [left,right]=await Promise.all([a.take('state'),b.take('state')]);

  c.send('private');
  const {code}=await c.take('directory',m=>m.code);
  assert.match(code,/^\d{6}$/);
  d.send('code',{code});
  const [local,remote]=await Promise.all([c.take('state'),d.take('state')]);
  assert.notEqual(left.room,local.room);
  const [game,other]=await Promise.all([startRoom(a,b,left,right),startRoom(c,d,local,remote)]);
  assert.notEqual(game.match.id,other.match.id);
  a.send('chat',{room:left.room,match:game.match.id,from:right.id,text:' <b>Hola</b> '});
  const message=await b.take('chat');
  assert.equal(message.from,left.id);
  assert.equal(message.text,'<b>Hola</b>');
  a.send('chat',{room:left.room,match:game.match.id,text:'otro'});
  assert.match((await a.take('chat-error')).message,/Espera/);
  d.send('chat',{room:left.room,match:game.match.id,text:'otro'});
  assert.match((await d.take('chat-error')).message,/Sala/);
  assert.equal(game.match.state.p.team.length,6);
  assert.equal(game.match.state.p.team[0].hp,181);
  const [first,second]=await Promise.all([
    turn(a,b,left.room,game.match,0,true),turn(c,d,local.room,other.match,0)
  ]);
  assert.equal(first.state.a.team[0].hp,1);
  assert.equal(second.state.a.team[0].hp,1);
  assert.ok(first.events.some(event=>event[0]==='say' && event[1].includes('Vidasfera')));
  const result=await turn(a,b,left.room,game.match,1);
  assert.equal(result.state.over,'p');
  d.send('action',{room:local.room,match:other.match.id,turn:1,kind:'resign'});
  await c.take('state',s=>s.match?.notice.includes('rendido'));

  b.send('lobby',{room:left.room});
  await a.take('state',s=>s.match===null && s.players.every(p=>!p.ready));
  await startRoom(a,b,left,right);
  a.ws.close();
  const dropped=await b.take('state',s=>s.match?.notice.includes('desconectado'));
  assert.equal(dropped.match.state.over,'a');
  assert.equal(dropped.canRematch,false);
});

test('matchmaking, expiry, invalid teams and rate limits',async t=>{
  let time=Date.now();
  const host=await setup(t,{now:()=>time,roomTTL:1000,limit:2});
  const a=await trainer(t,host,'Rojo'), b=await trainer(t,host,'Azul');
  a.send('private');
  const {code}=await a.take('directory',m=>m.code);
  time+=1001;
  b.send('code',{code});
  assert.match((await b.take('error')).message,/caducado/);
  a.send('idle');
  await a.take('directory',m=>m.code===null);
  a.send('queue');
  await a.take('directory',m=>m.queued);
  b.send('queue');
  const [first,second]=await Promise.all([a.take('state'),b.take('state')]);
  assert.equal(first.room,second.room);
  for(const team of [[{id:1026,moves:['tackle']}],[{id:25,moves:['falso']}],[{id:25,moves:['tackle'],item:'type:fake'}]]) {
    a.send('ready',{room:first.room,ready:true,team});
    await a.take('error');
  }
  a.send('action',{room:'otra'});
  assert.match((await a.take('error')).message,/sala/);
  b.ws.send('{');
  assert.match((await b.take('error')).message,/JSON/);
  b.ws.send(Buffer.from('texto'));
  assert.match((await b.take('error')).message,/texto/);
  for(let i=0;i<14;i++) b.send('inventado');
  assert.equal((await once(b.ws,'close'))[0],1008);
  await a.take('left');
});

test('online resume retains pending actions, rejects tokens of connected players and resolves only once',async t=>{
  const host=await setup(t,{reconnectTTL:3000});
  const red=await trainer(t,host,'Rojo',true),blue=await trainer(t,host,'Azul',true);
  red.send('queue');await red.take('directory',m=>m.queued);
  blue.send('queue');
  const first=await red.take('state'),second=await blue.take('state');
  const {room,match}=await startRoom(red,blue,first,second);
  const fields={room,match:match.id,turn:0,revision:0,kind:'move',index:0};
  red.send('action',fields);
  await red.take('state',s=>s.match?.submitted);
  red.send('action',{...fields,kind:'cancel'});
  await red.take('state',s=>s.match?.submitted===false);
  red.send('action',fields);
  await red.take('state',s=>s.match?.submitted);
  const intruder=await trainer(t,host);
  intruder.send('resume',{token:second.resume});
  assert.match((await intruder.take('error')).message,/caducado/);
  const closed=once(blue.ws,'close');blue.ws.terminate();await closed;
  await red.take('state',s=>s.disconnected===true);
  const replacement=await trainer(t,host);
  replacement.send('resume',{token:second.resume});
  const resumed=await replacement.take('state',s=>s.match?.id===match.id);
  assert.equal(resumed.id,second.id);
  assert.equal(resumed.match.revision,0);
  assert.equal(resumed.match.submitted,false);
  assert.equal(resumed.disconnected,false);
  assert.equal((await red.take('state',s=>!s.disconnected)).match.submitted,true);
  replacement.send('action',fields);
  assert.equal((await replacement.take('state',s=>s.match?.revision===1)).match.state.turn,1);
  replacement.send('action',fields);
  assert.match((await replacement.take('error')).message,/turno/);
});

test('two browsers open Online PvP and play in the existing arena over real HTTP and WebSocket',async t=>{
  const host=await setup(t,{serve,origin:req=>'http://'+req.headers.host,reconnectTTL:6500});
  const browsers=await Promise.all([1,2].map(()=>chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})));
  t.after(()=>Promise.all(browsers.map(browser=>browser.close())));
  const pages=await Promise.all(browsers.map(browser=>browser.newPage({reducedMotion:'reduce'})));
  const errors=[];
  for(const [i,page] of pages.entries()) {
    page.setDefaultTimeout(10000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.addInitScript(({names,team})=>{
      const n=Array.from({length:1025},(_,i)=>names[i+1]||'pokemon'+(i+1));
      const ty=n.map(name=>name==='gyarados'?['water','flying']:['electric']);
      localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),n,ty}));
      localStorage.setItem('neggydex_battle_v1',JSON.stringify({
        team:[...team.map(({id,moves,item})=>({id,item,mv:moves.map(slug=>({slug,n:slug,t:'normal',c:'physical'}))})),...Array(6-team.length).fill(null)]
      }));
    },{names,team:i?blue:red});
    await page.goto('http://'+host,{waitUntil:'domcontentloaded'});
    await page.locator('#t-battle').click();
    await page.locator('#bt-mode-pvp').click();
    await page.locator('#bt-go').click();
    await page.getByLabel('Conexión').selectOption('online');
    await page.getByLabel('Alias de entrenador').fill(i?'Azul':'Rojo');
    await page.getByRole('button',{name:'Conectar online'}).click();
    await page.getByRole('heading',{name:'Jugadores disponibles'}).waitFor();
    assert.equal(await page.locator('#bt-slots .slot').count(),6);
  }
  const [a,b]=pages;
  await Promise.all(pages.map(page=>page.route('https://**/*',route=>route.abort())));
  await a.getByRole('button',{name:'Crear sala privada'}).click();
  await a.locator('#lan-wait-note').filter({hasText:/\d{6}/}).waitFor();
  await b.getByLabel('Código de sala').fill((await a.locator('#lan-wait-note').textContent()).match(/\d{6}/)[0]);
  await b.getByRole('button',{name:'Entrar en sala'}).click();
  for(const page of pages) await page.getByRole('button',{name:'Marcar equipo como preparado'}).click();
  await a.getByRole('button',{name:'Iniciar partida'}).click();
  await b.getByLabel('Velocidad',{exact:true}).selectOption('instant');
  await a.getByLabel('Velocidad',{exact:true}).selectOption('fast');
  await a.locator('#lan-chat summary').click();
  await a.getByLabel('Mensaje al rival').fill('<b>Durante el combate</b>');
  await a.getByLabel('Mensaje al rival').press('Enter');
  await b.locator('#lan-unread').filter({hasText:'(1)'}).waitFor();
  await b.locator('#lan-chat summary').click();
  assert.match(await b.locator('#lan-messages').innerText(),/Rojo · <b>Durante el combate<\/b>/);
  assert.equal(await b.locator('#lan-messages b').count(),0);
  await b.reload({waitUntil:'domcontentloaded'});
  await b.locator('#bt-ctl .mc').first().waitFor();
  assert.equal(await b.getByLabel('Velocidad',{exact:true}).inputValue(),'instant');
  for(let i=0;i<2;i++) {
    for(const [j,page] of pages.entries()) {
      await page.getByRole('button',{name:/Ataques/}).click();
      await page.locator('#bt-ctl .mc').filter({hasText:j?'Placaje':'Rayo'}).click();
    }
  }
  await a.getByRole('heading',{name:'VICTORIA',exact:true}).waitFor();
  await b.getByRole('heading',{name:'DERROTA',exact:true}).waitFor();
  await b.getByRole('button',{name:'Volver al lobby',exact:true}).click();
  await a.getByRole('button',{name:'Marcar equipo como preparado'}).waitFor();
  await b.getByRole('button',{name:'Salir de la sesión'}).click();
  await a.getByRole('heading',{name:'Jugadores disponibles'}).waitFor();
  assert.deepEqual(errors,[]);
});
