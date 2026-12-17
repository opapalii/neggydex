const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {randomUUID} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');
const {WebSocket} = require('ws');
const {MemoryStore} = require('./helpers/memory-store.cjs');
const {individual, quiet, names} = require('./helpers/ranked-fixture.cjs');

const origin = 'https://neggy.dev';
const codeKey = 'tournament-arena-acceptance-test-only';
const failure = statusCode => Object.assign(Error('simulated store failure'), {statusCode});
async function until(read, predicate, timeout = 6000) {
  const end = Date.now() + timeout;
  let value;
  do {
    value = await read();
    if (predicate(value)) return value;
    await delay(22);
  } while (Date.now() < end);
  assert.fail('Timed out waiting for state: '+JSON.stringify(value));
}

async function setup(t, count = 3, timings = {}, serveApp = false) {
  const [{createOnlineServer}, {createTrainerAccounts}] = await Promise.all([
    import('../online/server.mjs'), import('../online/accounts.mjs')
  ]);
  const store = new MemoryStore();
  const accounts = createTrainerAccounts({store, registrationEnabled: true});
  const users = await Promise.all(Array.from({length: count}, (_, i) => accounts.register(`Arena${i}`, 'Liga-test-segura-123')));
  const userId = index => users[index].account.userId;
  let active, root, offset = 0;
  const now = () => Date.now() + offset;
  const sockets = new Set();
  async function stop() {
    if (!active) return;
    const server = active;
    active = null;
    for (const socket of sockets) socket.terminate();
    await new Promise(resolve => server.close(resolve));
  }
  t.after(stop);
  async function start() {
    active = createOnlineServer({trainerEnabled: true, trainerStore: store, now, trustHttpsProxy: true,
      tournamentsEnabled: true, tournamentOrganizers: userId(0), tournamentCodeKey: codeKey,
      ...(serveApp ? {serve: require('../lan/assets.cjs'), origin: req => 'http://'+req.headers.host} : {}),
      tournamentTimings: {tick: 25, poll: 100, heartbeatGap: 8000, verify: 200, between: 150, retry: 30, ...timings}});
    active.listen(0, '127.0.0.1');
    await once(active, 'listening');
    root = `127.0.0.1:${active.address().port}`;
  }
  await start();
  const request = async (index, route, post) => {
    const response = await fetch(`http://${root}/api/trainer/${route}`, {method: post ? 'POST' : 'GET',
      headers: {'X-Forwarded-Proto': 'https', Authorization: 'Bearer '+users[index].session.token,
        ...(post ? {'Content-Type': 'application/json'} : {})}, ...(post ? {body: JSON.stringify(post)} : {})});
    return {code: response.status, data: await response.json()};
  };
  const http = async (index, route, body, status = 200) => {
    const reply = await request(index, route, body);
    assert.equal(reply.code, status, JSON.stringify(reply.data));
    return reply.data;
  };
  const ws = async (protocols, headers = {origin}) => {
    const socket = new WebSocket(`ws://${root}/ws`, protocols, headers.origin ? {origin: headers.origin} : {});
    const messages = [];
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('message', raw => messages.push(JSON.parse(raw)));
    socket.on('error', () => {});
    const code = await new Promise(resolve => {
      socket.once('open', () => resolve(101));
      socket.once('unexpected-response', (_, response) => { response.resume(); socket.terminate(); resolve(response.statusCode); });
      socket.once('error', () => resolve(0));
    });
    return {socket, code, messages,
      state: (predicate = () => true) => until(() => messages.find(msg => msg.type === 'state' && predicate(msg)), Boolean),
      send: msg => socket.send(JSON.stringify(msg)),
      async close() { if (socket.readyState !== WebSocket.CLOSED) { const done = once(socket, 'close'); socket.close(); await done; } }
    };
  };
  async function event(entrants = [1, 2], bestOf = 3) {
    const when = now();
    const {tournament} = await http(0, 'tournaments', {requestId: randomUUID(), name: 'Liga Arena', visibility: 'public',
      format: 'gen9bssregi', bestOf, capacity: 16, closesAt: new Date(when + 60_000).toISOString(),
      startsAt: new Date(when + 60_001).toISOString(), endsAt: new Date(when + 86_400_000).toISOString()}, 201);
    const route = `tournaments/${tournament.id}`;
    const byEntry = new Map();
    for (const index of entrants) {
      const {entry} = await http(index, `${route}/register`, {});
      byEntry.set(entry.id, index);
      await http(index, `${route}/confirm`, {team: index % 2 ? individual : quiet});
    }
    await http(0, `${route}/close`, {});
    const detail = await http(0, route);
    const first = detail.bracket.rounds.flat().find(series => series.state === 'queued');
    const arena = `${route}/arena/${first.id}`;
    const players = first.slots.map(id => byEntry.get(id));
    const bump = ms => { offset += ms; };
    bump(60_100);
    const wait = (index, state) => until(() => http(index, arena), data => data.state === state, 3500);
    async function checkIn() {
      await wait(players[0], 'check_in');
      await Promise.all(players.map(index => http(index, arena+'/check-in', {})));
    }
    const ticket = index => http(index, arena+'/ticket', {});
    const use = data => ws([data.protocol, data.ticket]);
    async function connect() {
      await checkIn();
      return Promise.all(players.map(async index => use(await ticket(index))));
    }
    return {tournament, route, first, arena, players, byEntry, bump, wait, checkIn, ticket, use, connect};
  }
  return {get root() { return root; }, store, http, request, ws, event, userId, stop, start, now, advance: ms=>{offset+=ms}};
}

function action(connection, state, kind, choice) {
  connection.send({type: 'action', room: state.room, match: state.match.id, revision: state.match.revision, kind, choice});
}

test('dieciséis entrenadores esperan por HTTP, la reserva respeta cinco WSS y los tickets se consumen una sola vez', async t => {
  const env = await setup(t, 17);
  const casual = [];
  for (let i=0; i<5; i++) casual.push(await env.ws());
  assert.ok(casual.every(socket => socket.code === 101));
  const {arena, first, players, byEntry, route, checkIn, wait, ticket, use} = await env.event(Array.from({length:16}, (_, i) => i+1));
  await wait(players[0], 'waiting_capacity');
  await env.http(players[0], arena+'/check-in', {}, 409);
  const other = (await env.http(0, route)).bracket.rounds[0].find(series => series.id !== first.id);
  await env.http(byEntry.get(other.slots[0]), `${route}/arena/${other.id}/check-in`, {}, 409);
  await casual[0].close();
  await wait(players[1], 'waiting_capacity');
  await casual[1].close();
  await checkIn();
  assert.equal((await env.ws()).code, 429);
  const tickets = await Promise.all(players.map(ticket));
  const [left, duplicate, right] = await Promise.all([use(tickets[0]), use(tickets[0]), use(tickets[1])]);
  assert.deepEqual([left.code, duplicate.code, right.code].sort(), [101, 101, 403]);
  const player = left.code === 101 ? left : duplicate;
  const state = await player.state();
  assert.equal((await right.state()).match.id, state.match.id);
  assert.equal((await env.ws()).code, 429);
  await env.http(players[0], arena+'/ticket', {}, 409);
  action(player, state, 'resign');
  await player.state(msg => msg.tournament.score[1] === 1);
  const second = await player.state(msg => msg.tournament.game === 2);
  assert.notEqual(second.match.id, state.match.id);
  action(player, second, 'resign');
  await player.state(msg => msg.tournament.score[1] === 2);
  const view = await env.http(0, route);
  assert.equal(view.bracket.rounds[0][0].winner, first.slots[1]);
  assert.equal(view.bracket.rounds[0][0].state, 'decided');
  assert.equal(view.bracket.rounds[1][0].slots[0], first.slots[1]);
});

test('BO1 guarda una vez, valida elecciones y plantilla, y mantiene ELO y progresión', async t => {
  const env = await setup(t);
  const event = await env.event([1, 2], 1);
  const [a, b] = await event.connect();
  const original = env.store.batch.bind(env.store);
  let attempted = 0, committed = 0, allowResult = false;
  env.store.batch = async (pk, operations) => {
    if (operations.some(op => op.resourceBody?.type === 'tournament-game')) {
      attempted++;
      if (!allowResult) throw failure(429);
      await original(pk, operations);
      committed++;
      throw failure(503);
    }
    return original(pk, operations);
  };
  const aFirst = await a.state();
  const bFirst = await b.state();
  assert.equal(aFirst.match.request.teamPreview, true);
  const [strong, weak] = event.players[0] % 2 ? [a, b] : [b, a];
  const [strongState, weakState] = strong === a ? [aFirst, bFirst] : [bFirst, aFirst];
  strong.send({type: 'ready', room: strongState.room, competitive: 'gen7ou', team: quiet});
  await until(() => strong.messages, messages => messages.some(msg => msg.type === 'error'));
  await delay(5);
  action(strong, strongState, 'competitive', 'team 123');
  action(weak, weakState, 'competitive', 'team 123');
  let revision = 0;
  for (let phase=0; phase<12 && !attempted; phase++) {
    const left = await strong.state(msg => msg.match.revision > revision);
    revision = left.match.revision;
    const right = await weak.state(msg => msg.match.revision === left.match.revision);
    const choices = [[strong, left],[weak, right]];
    for (const [socket, snapshot] of choices) {
      const request = snapshot.match.request;
      if (!request || request.wait) continue;
      if (request.forceSwitch) {
        const index = request.side.pokemon.findIndex(mon => !mon.active && !mon.condition.endsWith('fnt'));
        action(socket, snapshot, 'competitive', `switch ${index+1}`);
      } else action(socket, snapshot, 'competitive', 'move 1');
    }
    await until(() => attempted || strong.messages.some(msg => msg.match?.revision>revision), Boolean);
  }
  await until(() => attempted, count => count >= 1);
  assert.equal(strong.messages.some(msg => msg.match?.state.over), false);
  assert.deepEqual((await env.http(0,event.route)).bracket.rounds[0][0].score,[0,0]);
  allowResult = true;
  const final = await strong.state(msg => !!msg.match.state.over && msg.tournament.score.includes(1));
  assert.equal(final.match.sides[final.match.state.over], final.id);
  const detail = await env.http(0, event.route);
  assert.equal(detail.state, 'completed');
  assert.equal(detail.champion, final.id);
  const receipts = [...env.store.documents.values()].filter(doc => doc.type === 'tournament-game');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].reason, 'played');
  assert.equal(committed, 1);
  for(const index of event.players){
    const stats = await env.store.get('stats', env.userId(index));
    assert.equal(stats.rating, 1000);
    assert.equal(stats.rankedMatches, 0);
    assert.equal(stats.experience, 0);
  }
});

test('recupera socket y revisión en vivo, y tras reiniciar conserva el juego confirmado y repite el pendiente', async t => {
  const env = await setup(t);
  const event = await env.event();
  const [a,b] = await event.connect();
  const first = await a.state();
  await b.state();
  await a.close();
  await b.state(msg => msg.disconnected);
  const returning = await event.use(await event.ticket(event.players[0]));
  const resumed = await returning.state(msg => !msg.disconnected);
  assert.equal(resumed.match.id, first.match.id);
  assert.equal(resumed.match.revision, first.match.revision);
  action(returning, resumed, 'resign');
  await b.state(msg => msg.tournament.score[1]===1);
  const pending = await b.state(msg => msg.tournament.game===2);
  await env.http(event.players[0], event.arena+'/ticket', {}, 409);
  await env.stop();
  await env.start();
  const [c,d] = await event.connect();
  const recovered = await d.state();
  assert.equal(recovered.tournament.game, 2);
  assert.deepEqual(recovered.tournament.score,[0,1]);
  assert.notEqual(recovered.match.id,pending.match.id);
  const cState = await c.state();
  action(c,cState,'resign');
  await d.state(msg => msg.tournament.score[1]===2);
  assert.equal([...env.store.documents.values()].filter(doc=>doc.type==='tournament-game').length,2);
});

test('incomparecencia con ventana sana, abandono tras la gracia y doble desconexión sin adjudicación', async t => {
  for (const outcome of ['no_show', 'abandonment', 'technical']) {
    const env = await setup(t, 3, {checkIn: 1000, reconnect: 160});
    const event = await env.event([1,2],1);
    if (outcome === 'no_show') {
      await event.wait(event.players[0], 'check_in');
      await env.http(event.players[0], event.arena+'/check-in', {});
    } else {
      const [a,b] = await event.connect();
      await a.state(); await b.state();
      if (outcome==='technical') await Promise.all([a.close(),b.close()]);
      else await a.close();
    }
    const detail = await until(() => env.http(0,event.route), view => {
      const match = view.bracket.rounds[0][0];
      return outcome === 'technical' ? match.state==='paused'||match.state==='check_in' : match.state==='decided';
    });
    const match = detail.bracket.rounds[0][0];
    if (outcome === 'technical') {
      assert.equal(match.winner,null);
      assert.deepEqual(match.score,[0,0]);
    } else {
      assert.equal(match.reason,outcome);
      assert.equal(match.winner,event.first.slots[outcome==='no_show'?0:1]);
      assert.equal(detail.champion,null);
    }
    assert.equal([...env.store.documents.values()].some(doc=>doc.type==='tournament-game'),false);
  }
});

test('la caducidad de admisión y una pausa del proceso liberan plazas sin castigar al jugador', async t => {
  const env = await setup(t, 3, {admission: 170, checkIn: 1000, heartbeatGap: 800});
  const event = await env.event([1, 2], 1);
  await event.wait(event.players[0], 'check_in');
  await env.http(event.players[0], event.arena+'/check-in', {});
  event.bump(2000);
  await until(() => env.http(event.players[0],event.arena), status => status.state === 'check_in' && !status.present);
  await event.checkIn();
  const unused = await event.ticket(event.players[0]);
  assert.equal((await env.ws([unused.protocol,unused.ticket],{origin:'https://otro.invalid'})).code,403);
  await delay(240);
  assert.equal((await event.use(unused)).code,403);
  const casual = [];
  for(let i=0;i<5;i++)casual.push(await env.ws());
  assert.ok(casual.every(socket=>socket.code===101));
  const detail = await env.http(0,event.route);
  const series = detail.bracket.rounds[0][0];
  assert.equal(series.winner,null);
  assert.deepEqual(series.score,[0,0]);
});

test('el bloqueo sobrevenido cierra un cruce en juego sin anunciar el bloqueo ni dar victoria', async t => {
  const env = await setup(t);
  const event = await env.event([1,2],1);
  const [a,b] = await event.connect();
  await a.state(); await b.state();
  const {socialCode} = await import('../online/social.mjs');
  await env.http(event.players[0],'social',{action:'block',code:socialCode(env.userId(event.players[1]))});
  const detail = await until(() => env.http(0,event.route), view => view.state==='completed');
  assert.equal(detail.bracket.rounds[0][0].state,'void');
  assert.equal(detail.bracket.rounds[0][0].reason,'unavailable');
  assert.equal(detail.champion,null);
  assert.equal([...env.store.documents.values()].some(doc=>doc.type==='tournament-game'),false);
});

test('los empates conservan el marcador, reprograman una vez y anulan un cruce irresoluble', async () => {
  const [{tournamentSeries},{buildBracket},{tournamentRules}] = await Promise.all([
    import('../online/tournament-series.mjs'),import('../online/tournament-bracket.mjs'),import('../online/tournament-team.mjs')
  ]);
  const store = new MemoryStore();
  const entries = ['A','B'];
  const id = 'draw-test', pk = 'tournament:'+id;
  const getMeta = () => store.get('meta',pk);
  const replace = (before, resourceBody) => ({operationType:'Replace',id:before.id,ifMatch:before._etag,resourceBody});
  const domain = tournamentSeries({store,getMeta,active:getMeta,replace,retry:work=>work(),now:Date.now});
  await store.create({id:'meta',pk,tournamentId:id,state:'running',entries,rules:tournamentRules,bestOf:3,
    startsAt:Date.now()-1,endsAt:Date.now()+60_000,bracket:buildBracket(entries)});
  let fence;
  async function open() {
    fence = randomUUID();
    await domain.open(id,'1:1',fence);
    await domain.change({id,seriesId:'1:1',fence},{kind:'admitting'});
  }
  async function game(winner) {
    const match = randomUUID(), attempt = {id,seriesId:'1:1',fence};
    await domain.change(attempt,{kind:'start',match});
    const event={kind:'game',match,winner,reason:winner?'played':'draw',revision:120,turn:120,at:Date.now()};
    const result = await domain.change(attempt,event);
    assert.deepEqual((await domain.change(attempt,event)).bracket,result.bracket);
    return result.bracket.rounds[0][0];
  }
  await open();
  const [,winner] = (await getMeta()).bracket.rounds[0][0].slots;
  await game(winner);
  assert.equal((await game(null)).state,'between_games');
  const paused = await game(null);
  assert.equal(paused.state,'paused');
  assert.deepEqual(paused.score,[0,1]);
  const old = fence;
  await open();
  assert.equal(await domain.change({id,seriesId:'1:1',fence:old},{kind:'decide',winner,reason:'abandonment'}),null);
  assert.equal((await game(null)).state,'between_games');
  assert.equal((await game(null)).state,'void');
  const final = await getMeta();
  assert.equal(final.state,'completed');
  assert.equal(final.champion,null);
  assert.equal([...store.documents.values()].filter(doc=>doc.type==='tournament-game').length,5);
});

test('una desconexión durante el guardado del inicio conserva la gracia y el mismo juego', async t => {
  const env = await setup(t, 3, {reconnect: 2000});
  const event = await env.event([1, 2], 1);
  const original = env.store.batch.bind(env.store);
  let starting, resume;
  const observed = new Promise(resolve => { starting = resolve; });
  const wait = new Promise(resolve => { resume = resolve; });
  t.after(resume);
  env.store.batch = async (pk, operations) => {
    if (operations.some(op => op.resourceBody?.arena?.match && op.resourceBody.bracket.rounds[0][0].state === 'playing')) {
      starting();
      await wait;
    }
    return original(pk, operations);
  };
  const [a,b] = await event.connect();
  await observed;
  await a.close();
  resume();
  const pending = await b.state(msg => msg.disconnected);
  const rebuilt = await event.use(await event.ticket(event.players[0]));
  const state = await rebuilt.state(msg => !msg.disconnected);
  assert.equal(state.match.id,pending.match.id);
  assert.equal(state.match.revision,0);
  assert.deepEqual(state.tournament.score,[0,0]);
});

test('dos navegadores abren la Arena desde el ticket y pueden conceder la serie', async t => {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']});
  t.after(() => browser.close());
  const env = await setup(t, 3, {}, true);
  const event = await env.event([1, 2], 1);
  await event.checkIn();
  let activeEvent = event;
  const enter = page => page.evaluate(({id, series}) => battlePvp.enterTournament(id, series),
    {id: activeEvent.tournament.id, series: activeEvent.first.id});
  const [a, b] = await Promise.all(event.players.map(async player => {
    const page = await browser.newPage({reducedMotion: 'reduce'});
    page.setDefaultTimeout(15_000);
    await page.route('https://**/*', route => route.abort());
    await page.addInitScript(names => localStorage.setItem('neggydex_base_v1', JSON.stringify({t: Date.now(),
      n: Array.from({length: 1025}, (_, i) => names[i+1] || 'pokemon'+(i+1)),
      ty: Array.from({length: 1025}, () => ['ground'])})), names);
    await page.exposeFunction('localTournamentTicket', () => activeEvent.ticket(player));
    await page.goto('http://'+env.root, {waitUntil: 'domcontentloaded'});
    await page.locator('#t-battle').click();
    await page.evaluate(() => { PREF.battleStill = true; PREF.battleSpeed = 'instant'; trainerTournamentTicket = localTournamentTicket; });
    assert.equal(await enter(page), true);
    await page.locator('.competitive-roster .sw').first().waitFor();
    assert.equal(await page.locator('#lan-chat').isHidden(), true);
    return page;
  }));
  await a.evaluate(() => battlePvp.concedeTournament());
  await b.waitForFunction(() => document.querySelector('#lan-status').textContent === 'El cruce ha terminado.');
  const result = await env.http(0, event.route);
  assert.equal(result.state, 'completed');
  assert.equal(result.bracket.rounds[0][0].reason, 'resign');
  activeEvent = await env.event([1, 2], 1);
  await activeEvent.checkIn();
  assert.deepEqual(await Promise.all([enter(a), enter(b)]), [true, true]);
  await b.locator('.competitive-roster .sw').first().waitFor();
  await Promise.all([a.close(), b.close()]);
});

test('Trainer League 21D · inscripción, hojas, admisión, Arena y actividad de dos cuentas',async t=>{
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const env=await setup(t,9,{},true);
  const root='http://'+env.root,errors=[];
  const create=visibility=>env.http(0,'tournaments',{requestId:randomUUID(),name:'Copa del Faro',visibility,
    format:'gen9bssregi',bestOf:3,capacity:8,closesAt:new Date(env.now()+60_000).toISOString(),
    startsAt:new Date(env.now()+61_000).toISOString(),endsAt:new Date(env.now()+86_400_000).toISOString()},201);
  const {tournament}=await create('public');
  const click=(page,name)=>page.locator('#cup').getByRole('button',{name,exact:true}).click();
  const shot=async(page,file)=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Ancho de '+file);
    if(process.env.CUP_CAPTURE_DIR)await page.screenshot({path:require('node:path').join(process.env.CUP_CAPTURE_DIR,file+'.png')});
  };
  const pages=await Promise.all([1,2].map(async index=>{
    const members=individual.map(m=>({...m,mv:[{slug:'earthquake',n:'Terremoto',t:'ground',c:'physical'}]}));
    await env.http(index,'library',{version:0,favorites:[],teams:[{id:'uno',name:'Dunas',m:[...members,null,null,null]}]});
    const width=index===1?1366:390;
    const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(!url.pathname.startsWith('/api/trainer/'))return route.abort();
      const headers=await req.allHeaders();
      const cors={'access-control-allow-origin':root,'access-control-allow-headers':'authorization,content-type',
        'access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
      const response=await fetch(root+url.pathname+url.search,{method:req.method(),headers:{
        origin:root,'x-forwarded-proto':'https',...(headers.authorization?{authorization:headers.authorization}:{}),
        ...(headers['content-type']?{'content-type':headers['content-type']}:{})},body:req.postData()??undefined});
      await route.fulfill({status:response.status,headers:cors,body:await response.text(),contentType:'application/json'});
    });
    await page.addInitScript(names=>localStorage.setItem('neggydex_base_v1',JSON.stringify({t:Date.now(),
      n:Array.from({length:1025},(_,i)=>names[i+1]||'pokemon'+(i+1)),
      ty:Array.from({length:1025},()=>['ground'])})),names);
    await page.goto(root,{waitUntil:'domcontentloaded'});
    await page.evaluate(theme=>{appearancePref('appearance',theme);PREF.battleSpeed='instant'},index===1?'light':'dark');
    await page.locator('#b-trainer').click();
    await page.locator('#trainer-login-name').fill('Arena'+index);
    await page.locator('#trainer-login-password').fill('Liga-test-segura-123');
    await page.locator('#trainer-login-form').getByRole('button',{name:'Entrar en mi cuenta',exact:true}).click();
    await page.locator('#cup-open').waitFor();
    await page.locator('#cup-open').focus();
    await page.locator('#cup-open').press('Enter');
    await page.locator('.cup-event').waitFor();
    await shot(page,'copa-lista-'+width);
    await click(page,'Ver torneo');
    await click(page,'Inscribirme');
    await page.getByLabel('Equipo de la biblioteca').selectOption('uno');
    await click(page,'Confirmar equipo');
    await page.getByText('Equipo confirmado',{exact:true}).waitFor();
    return page;
  }));
  const [a,b]=pages,base='tournaments/'+tournament.id;
  await env.http(0,base+'/close',{});
  env.advance(62_000);
  await until(()=>env.http(1,base+'/arena/1:1'),d=>d.state==='check_in');
  await Promise.all(pages.map(async page=>{
    await click(page,'Actualizar');
    await page.getByRole('button',{name:'Confirmar presencia'}).waitFor();
    await shot(page,'copa-cuadro-'+page.viewportSize().width);
    await page.getByText('Hojas de equipo abiertas').click();
    await page.locator('.cup-set').nth(5).waitFor();
    assert.doesNotMatch(await page.locator('#cup details').innerText(),/evs|ivs|fingerprint|nickname/i);
    await page.getByText('Hojas de equipo abiertas').click();
    await click(page,'Confirmar presencia');
  }));
  await Promise.all(pages.map(async page=>{
    await click(page,'Actualizar');
    await click(page,'Entrar en Arena');
    await page.locator('.competitive-roster .sw').first().waitFor();
  }));
  await a.evaluate(()=>battlePvp.concedeTournament());
  await b.waitForFunction(()=>document.querySelector('#lan-status').textContent==='El cruce ha terminado.');
  await b.locator('#b-trainer').click();
  await b.locator('#cup-open').click();
  await click(b,'Mis torneos');
  await b.locator('.cup-phase').filter({hasText:'Finalizado'}).waitFor();
  await click(b,'Ver torneo');
  // La cesión sin partidas disputadas da el cruce al rival, pero no concede el título.
  await b.getByText('El torneo terminó sin campeón.',{exact:true}).waitFor();
  await b.locator('.cup-win').getByText('Tú ✓').waitFor();
  await b.getByText(/Serie concedida/).waitFor();
  const invite=await create('private');
  assert.ok(!(await env.http(2,'tournaments/history')).tournaments.some(t=>t.id===invite.tournament.id));
  await click(b,'← Volver');
  await click(b,'Públicos');
  await b.getByLabel('Código privado').fill(invite.code.toLowerCase());
  await click(b,'Inscribirme con código');
  await b.getByLabel('Equipo de la biblioteca').waitFor();
  assert.equal((await env.http(1,'tournaments/history')).tournaments.length,1);
  assert.equal((await env.http(2,'tournaments/history')).tournaments.length,2);
  assert.equal(await b.evaluate(code=>JSON.stringify(localStorage).includes(code),invite.code),false);
  await click(b,'← Trainer League');
  assert.equal(await b.locator('#cup-body').innerText(),'');
  await env.http(0,'tournaments/'+invite.tournament.id+'/cancel',{});
  await env.event([1,2,3,4,5,6,7,8]);
  await b.locator('#cup-open').click();
  await click(b,'Ver torneo');
  await b.locator('.cup-bracket').waitFor();
  await b.setViewportSize({width:320,height:900});
  await click(b,'Final');
  assert.equal(await b.locator('.cup-current li').count(),1);
  await click(b,'Cuartos');
  assert.equal(await b.locator('.cup-current li').count(),4);
  await shot(b,'copa-rondas-320');
  await b.setViewportSize({width:1366,height:1050});
  await b.locator('.cup-bracket').evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot(b,'copa-rondas-1366');
  assert.equal(await b.locator('.cup-rounds li:visible').count(),7);
  await click(b,'← Trainer League');
  await b.route('**/api/trainer/tournaments',route=>route.fulfill({status:404,
    headers:{'access-control-allow-origin':root},json:{error:'Ruta no encontrada.'}}));
  await b.locator('#cup-open').click();
  await b.getByText('Torneos aún no disponibles').waitFor();
  assert.equal(await b.locator('#cup input').count(),0);
  assert.deepEqual(errors,[]);
});
