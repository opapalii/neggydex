const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {randomUUID} = require('node:crypto');
const {MemoryStore} = require('./helpers/memory-store.cjs');
const {individual, quiet, vgc} = require('./helpers/ranked-fixture.cjs');

const start = Date.parse('2026-03-05T12:00:00Z');
const key = 'key-exclusively-for-tournament-tests';
const event = (fields = {}) => ({
  requestId: randomUUID(), name: 'Liga de Cobalto', visibility: 'public', format: 'gen9bssregi',
  bestOf: 3, capacity: 16, closesAt: '2026-03-06T12:00:00Z', startsAt: '2026-03-06T13:00:00Z',
  endsAt: '2026-03-07T12:00:00Z', ...fields
});
const path = 'tournaments';
const series = (view, round) => view.bracket.rounds[round - 1];

async function setup(t, count = 4, options = {}) {
  const [{createOnlineServer}, {createTrainerAccounts}, {createSocial}] = await Promise.all([
    import('../online/server.mjs'), import('../online/accounts.mjs'), import('../online/social.mjs')
  ]);
  const store = new MemoryStore();
  let time = start;
  const now = () => time;
  const advance = (delta) => { time += delta; };
  const accounts = createTrainerAccounts({store, registrationEnabled: true});
  const users = await Promise.all(Array.from({length: count}, (_, i) => accounts.register(`Trainer${i}`, 'Liga-test-segura-123')));
  const id = (index) => users[index].account.userId;
  const social = createSocial({store, now});
  const {defaultFlag, ...settings} = options;
  const server = createOnlineServer({trainerEnabled: true, trainerStore: store, now, trustHttpsProxy: true,
    tournamentOrganizers: `${id(0)},${id(1)}`, tournamentCodeKey: key,
    ...(defaultFlag ? {} : {tournamentsEnabled: true}), ...settings});
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}/api/trainer/`;
  const fetchApi = async (index, route, method = 'GET', body) => {
    const response = await fetch(root + route, {method, headers: {'X-Forwarded-Proto': 'https',
      ...(users[index] ? {Authorization: `Bearer ${users[index].session.token}`} : {}),
      ...(body ? {'Content-Type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
    return {status: response.status, data: await response.json()};
  };
  async function expect(status, index, route, method = 'GET', body) {
    const result = await fetchApi(index, route, method, body);
    assert.equal(result.status, status, JSON.stringify(result.data));
    return result.data;
  }
  const post = (status, index, route, body = {}) => expect(status, index, route, 'POST', body);
  const create = async (settings) => (await post(201, 0, path, event(settings)));
  return {advance, store, id, social, expect, fetchApi, post, create};
}

const statusError = statusCode => Object.assign(Error('simulated store failure'), {statusCode});
const committed = (operations, type) => operations.some(op => op.operationType === 'Create' && op.resourceBody.type === type);

test('la bandera está desactivada por defecto y una configuración incompleta cierra la API', async t => {
  const original = process.env.TOURNAMENTS_ENABLED;
  delete process.env.TOURNAMENTS_ENABLED;
  t.after(() => {
    if (original === undefined) delete process.env.TOURNAMENTS_ENABLED;
    else process.env.TOURNAMENTS_ENABLED = original;
  });
  const defaults = await setup(t, 2, {defaultFlag: true});
  await defaults.expect(404, 0, path);
  await defaults.post(404, 0, path, event());
  const missingKey = await setup(t, 2, {tournamentCodeKey: ''});
  await missingKey.expect(404, 0, path);
});

test('la API exige cuenta, administra por dueño autorizado y reserva un único torneo', async t => {
  const {expect, fetchApi, post, create} = await setup(t);
  await expect(401, null, path);
  await post(403, 2, path, event());
  await post(400, 0, path, event({capacity: 17}));
  await post(400, 0, path, event({format: '__proto__'}));
  await post(400, 0, path, event({bestOf: 2}));
  const [left, right] = await Promise.all([0, 1].map(index => fetchApi(index, path, 'POST', event())));
  assert.deepEqual([left.status, right.status].sort(), [201, 409]);
  const organizer = left.status === 201 ? 0 : 1;
  const active = (organizer === 0 ? left : right).data.tournament;
  const route = `${path}/${active.id}`;
  assert.deepEqual((await expect(200, 2, path)).tournaments.map(item => item.id), [active.id]);
  assert.equal((await expect(200, organizer, route)).canManage, true);
  await post(403, 1 - organizer, `${route}/close`);
  await post(403, 2, `${route}/cancel`);
  const closed = await post(200, organizer, `${route}/close`);
  assert.equal(closed.tournament.reason, 'not_enough_confirmed');
  assert.equal((await post(200, organizer, `${route}/close`)).tournament.state, 'cancelled');
  assert.notEqual((await create()).tournament.id, active.id);
});

test('código privado recuperable, datos privados ocultos, bloqueos y límite de intentos', async t => {
  const {expect, post, id, social, store} = await setup(t, 5);
  const body = event({visibility: 'private'});
  const [first, retry] = await Promise.all([post(201, 0, path, body), post(201, 0, path, body)]);
  assert.deepEqual(first, retry);
  assert.match(first.code, /^[A-Z2-7]{12}$/);
  const {id: tournamentId} = first.tournament;
  const route = `${path}/${tournamentId}`;
  await post(409, 0, path, {...body, name: 'Otro nombre'});
  assert.deepEqual(await expect(200, 2, path), {tournaments: []});
  await expect(404, 2, route);
  await post(404, 2, `${route}/close`);
  assert.deepEqual(await post(404, 2, `${route}/register`),
    await post(404, 2, `${path}/${'0'.repeat(32)}/register`));
  await post(404, 2, `${path}/join`, {code: '000000000000'});
  await social.change(id(0), {action: 'block', code: (await social.get(id(2))).id});
  const blocked = await post(404, 2, `${path}/join`, {code: first.code});
  assert.deepEqual(await post(404, 3, `${path}/join`, {code: first.code.startsWith('A') ? 'BAAAAAAAAAAA' : 'AAAAAAAAAAAA'}), blocked);
  const entry = await post(200, 3, `${path}/join`, {code: first.code});
  assert.deepEqual(await post(200, 3, `${path}/join`, {code: first.code}), entry);
  const detail = await expect(200, 3, route);
  assert.equal(detail.entry.id, entry.entry.id);
  assert.equal(Object.hasOwn(detail, 'code'), false);
  assert.equal(JSON.stringify(detail).includes(id(0)), false);
  assert.equal(JSON.stringify([...store.documents.values()]).includes(first.code), false);
  await social.change(id(3), {action: 'block', code: (await social.get(id(0))).id});
  await expect(404, 3, route);
  for (let attempt = 0; attempt < 8; attempt++) await post(404, 4, `${path}/join`, {code: '000'});
  await post(429, 4, `${path}/join`, {code: first.code});
  await post(200, 0, `${route}/cancel`);
  assert.deepEqual(await post(404, 1, `${path}/join`, {code: first.code}), blocked);
});

test('inscripciones concurrentes caben una vez, con un máximo de dieciséis plazas', async t => {
  const {create, expect, post, fetchApi} = await setup(t, 18);
  const route = `${path}/${(await create()).tournament.id}`;
  const results = await Promise.all([...Array.from({length: 17}, (_, i) => i), 0].map(index =>
    fetchApi(index, `${route}/register`, 'POST', {})));
  for (const result of results) assert.ok([200, 409].includes(result.status), JSON.stringify(result));
  const entries = results.filter(result => result.status === 200).map(result => result.data.entry.id);
  assert.equal(new Set(entries).size, 16);
  assert.equal((await expect(200, 17, route)).registeredCount, 16);
  const index = results.findIndex(result => result.status === 200);
  const [withdrawn, repeated] = await Promise.all([post(200, index, `${route}/withdraw`), post(200, index, `${route}/withdraw`)]);
  assert.deepEqual(withdrawn, repeated);
  await post(409, index, `${route}/register`);
  await post(200, 17, `${route}/register`);
  assert.equal((await expect(200, 17, route)).registeredCount, 16);
});

test('la confirmación congela la biblioteca, no se duplica y expone solo las hojas del cruce', async t => {
  const {create, id, post, expect, social, store} = await setup(t, 5);
  const route = `${path}/${(await create()).tournament.id}`;
  const tournamentId = route.split('/')[1];
  for (const i of [1, 2, 3, 4]) await post(200, i, `${route}/register`);
  const savedRoster = individual.map((slot, index) => ({...slot, nickname: `Privado${index}`, nature: 'Adamant',
    ivs: {spe: 8}, mv: [{slug: 'earthquake', n: 'Earthquake', t: 'ground', c: 'physical'}],
    ...(index === 0 ? {item: 'Life Orb', teraType: 'Water'} : {})}));
  await post(200, 1, 'library', {version: 0, favorites: [], teams: [{id: 'equipo', name: 'Equipo', m: [...savedRoster, null, null, null]}]});
  await post(404, 2, `${route}/confirm`, {teamId: 'equipo'});
  await post(400, 2, `${route}/confirm`, {team: [{id: 1, moves: ['Fake Move']}]});
  const confirmations = await Promise.all([post(200, 1, `${route}/confirm`, {teamId: 'equipo'}),
    post(200, 1, `${route}/confirm`, {teamId: 'equipo'})]);
  assert.deepEqual(confirmations[0], confirmations[1]);
  const a = confirmations[0].entry.id;
  const teamDoc = () => store.get(`team:${a}`, `tournament:${tournamentId}`);
  const saved = await teamDoc();
  assert.match(saved.fingerprint, /^[a-f0-9]{64}$/);
  await post(200, 1, 'library', {version: 1, favorites: [], teams: []});
  assert.deepEqual(await teamDoc(), saved);
  await post(409, 1, `${route}/confirm`, {team: quiet});
  await post(200, 2, `${route}/confirm`, {team: quiet});
  await post(200, 2, `${route}/unconfirm`);
  const b = (await post(200, 2, `${route}/confirm`, {team: individual})).entry.id;
  await post(200, 3, `${route}/confirm`, {team: quiet});
  await expect(404, 1, `${route}/sheets/1:1`);
  await post(200, 0, `${route}/close`);
  const view = await expect(200, 1, route);
  assert.equal(view.entry.state, 'locked');
  assert.equal(view.confirmedCount, 3);
  assert.equal((await expect(200, 4, route)).entry.state, 'expired');
  assert.equal(view.bracket.size, 4);
  const pair = series(view, 1).find(item => item.state === 'queued');
  const contestants = new Map([[a, 1], [b, 2], [(await expect(200, 3, route)).entry.id, 3]]);
  const players = pair.slots.map(slot => contestants.get(slot));
  const sheetsRoute = `${route}/sheets/${pair.id}`;
  await expect(404, 0, sheetsRoute);
  await expect(404, 4, sheetsRoute);
  await expect(404, [1, 2, 3].find(index => !players.includes(index)), sheetsRoute);
  for (const player of players) {
    const sheets = (await expect(200, player, sheetsRoute)).sheets;
    assert.equal(sheets.length, 2);
    for (const sheet of sheets) {
      assert.deepEqual(Object.keys(sheet).sort(), ['entryId', 'team']);
      for (const slot of sheet.team) {
        assert.ok(Object.keys(slot).every(key => ['species', 'item', 'ability', 'moves', 'teraType'].includes(key)));
      }
    }
  }
  assert.equal(saved.sheet[0].teraType, 'Water');
  assert.equal(saved.sheet[0].item, 'Life Orb');
  assert.equal(saved.roster[0].nickname, 'Privado0');
  assert.equal(JSON.stringify(view).includes('Earthquake'), false);
  await social.change(id(players[0]), {action: 'block', code: (await social.get(id(players[1]))).id});
  for (const player of players) await expect(404, player, sheetsRoute);
  await post(409, 1, `${route}/confirm`, {team: quiet});
  await post(409, 1, `${route}/unconfirm`);
  await post(409, 0, `${route}/register`);
  assert.deepEqual(await teamDoc(), saved);
  await post(200, players[0], `${route}/withdraw`);
  assert.equal(series(await expect(200, 0, route), 1).find(item => item.id === pair.id).reason, 'withdrawal');
});

test('cierre por fecha y reintentos tras escrituras confirmadas con respuesta perdida', async t => {
  const {store, post, expect, create, advance} = await setup(t);
  const rawBatch = store.batch.bind(store);
  let fail = (pk, operations) => pk === 'tournament-registry' && operations[0].resourceBody.tournamentId;
  store.batch = async (pk, operations) => {
    const result = await rawBatch(pk, operations);
    if (fail?.(pk, operations)) {
      fail = null;
      throw statusError(503);
    }
    return result;
  };
  const body = event();
  await post(503, 0, path, body);
  const listed = (await expect(200, 2, path)).tournaments;
  assert.equal(listed.length, 1);
  assert.equal((await post(201, 0, path, body)).tournament.id, listed[0].id);
  const route = `${path}/${listed[0].id}`;
  fail = (_, operations) => committed(operations, 'tournament-entry');
  await post(503, 1, `${route}/register`);
  await post(200, 1, `${route}/register`);
  await post(200, 2, `${route}/register`);
  fail = (_, operations) => committed(operations, 'tournament-team');
  await post(503, 1, `${route}/confirm`, {team: individual});
  await post(200, 1, `${route}/confirm`, {team: individual});
  await post(200, 2, `${route}/confirm`, {team: quiet});
  assert.equal((await expect(200, 3, route)).registeredCount, 2);
  advance(86_400_000);
  fail = (_, operations) => operations.some(op => op.resourceBody?.state === 'running');
  await expect(503, 3, route);
  const closed = await expect(200, 3, route);
  assert.equal(closed.state, 'running');
  assert.equal(closed.confirmedCount, 2);
  assert.deepEqual((await expect(200, 3, route)).bracket, closed.bracket);
  await post(409, 3, `${route}/register`);
  await post(200, 1, `${route}/withdraw`);
  assert.equal((await expect(200, 2, route)).state, 'completed');
  assert.notEqual((await create({closesAt: '2026-03-07T12:00:00Z', startsAt: '2026-03-07T13:00:00Z', endsAt: '2026-03-08T12:00:00Z'})).tournament.id, listed[0].id);
});

test('borrar la cuenta elimina el equipo y frena una inscripción pendiente del mismo usuario', async t => {
  const {create, id, store, post, expect, fetchApi} = await setup(t);
  const {tournament} = await create();
  const route = `${path}/${tournament.id}`;
  await post(200, 1, `${route}/register`);
  const player = (await post(200, 1, `${route}/confirm`, {team: individual})).entry.id;
  const rawBatch = store.batch.bind(store);
  let proceed, waiting;
  const pending = new Promise(resolve => { waiting = resolve; });
  const gate = new Promise(resolve => { proceed = resolve; });
  t.after(proceed);
  store.batch = async (pk, operations) => {
    if (operations.some(op => op.operationType === 'Create' && op.resourceBody.state === 'registered' && op.resourceBody.userId === id(2))) {
      waiting();
      await gate;
    }
    return rawBatch(pk, operations);
  };
  const enrollment = fetchApi(2, `${route}/register`, 'POST', {});
  await pending;
  await expect(200, 2, 'auth/account', 'DELETE');
  proceed();
  assert.equal((await enrollment).status, 409);
  await expect(200, 1, 'auth/account', 'DELETE');
  assert.equal(await store.get(`team:${player}`, `tournament:${tournament.id}`), null);
  const view = await expect(200, 3, route);
  assert.equal(view.registeredCount, 0);
  assert.equal(view.confirmedCount, 0);
  await expect(200, 0, 'auth/account', 'DELETE');
  assert.equal((await expect(200, 3, route)).state, 'cancelled');
  for (const doc of store.documents.values()) {
    if (!doc.pk.startsWith('tournament')) continue;
    for (let i = 0; i < 3; i++) assert.equal(JSON.stringify(doc).includes(id(i)), false);
  }
  await post(401, 1, path, event());
});

test('el cierre vence a una confirmación concurrente y no guarda una plantilla huérfana', async t => {
  const {create, store, post, expect, fetchApi} = await setup(t);
  const {tournament} = await create();
  const route = `${path}/${tournament.id}`;
  for (const index of [1, 2, 3]) await post(200, index, `${route}/register`);
  for (const index of [1, 2]) await post(200, index, `${route}/confirm`, {team: individual});
  const rawBatch = store.batch.bind(store);
  let release, waiting;
  const pending = new Promise(resolve => { waiting = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  t.after(release);
  store.batch = async (pk, operations) => {
    if (committed(operations, 'tournament-team')) {
      waiting();
      await gate;
    }
    return rawBatch(pk, operations);
  };
  const confirmation = fetchApi(3, `${route}/confirm`, 'POST', {team: quiet});
  await pending;
  await post(200, 0, `${route}/close`);
  release();
  assert.equal((await confirmation).status, 409);
  const view = await expect(200, 3, route);
  assert.equal(view.entry.state, 'expired');
  assert.equal(view.confirmedCount, 2);
  assert.equal(await store.get(`team:${view.entry.id}`, `tournament:${tournament.id}`), null);
});

test('cuadros de dos a dieciséis con pases en cruces distintos y origen/destino válidos', async () => {
  const {buildBracket} = await import('../online/tournament-bracket.mjs');
  for (let count = 2; count <= 16; count++) {
    const entries = Array.from({length: count}, (_, i) => String(i));
    const bracket = buildBracket(entries);
    const {size, rounds} = bracket;
    assert.equal(size, 2 ** Math.ceil(Math.log2(count)));
    const seeded = rounds[0].flatMap(series => series.sources).filter(Boolean).map(slot => slot.entryId);
    assert.deepEqual(seeded.sort(), entries.sort());
    assert.equal(rounds.flat().length, size - 1);
    const byes = rounds[0].filter(series => series.state === 'bye');
    assert.equal(byes.length, size - count);
    assert.ok(rounds[0].every(series => series.slots.some(Boolean)));
    for (const match of rounds.slice(0, -1).flat()) {
      const next = rounds.flat().find(series => series.id === match.next.seriesId);
      assert.deepEqual(next.sources[match.next.slot], {seriesId: match.id});
      if (match.state === 'bye') assert.equal(next.slots[match.next.slot], match.winner);
    }
  }
});

test('plantillas normalizadas válidas para Session y hoja sin teratipo en USUM', async () => {
  const [{tournamentTeam}, {simulator, validateRoster}] = await Promise.all([
    import('../online/tournament-team.mjs'), import('../online/competitive.mjs')
  ]);
  const sim = await simulator();
  const formats = ['gen9ou', 'gen9bssregi', 'gen9doublesou', 'gen9vgc2024regg', 'gen9vgc2025regi', 'gen7ou'];
  for (const format of formats) {
    const input = format === 'gen9bssregi' ? individual : vgc;
    const {roster, sheet} = await tournamentTeam(input, format);
    assert.doesNotThrow(() => validateRoster(sim, roster, format));
    if (format === 'gen7ou') assert.ok(sheet.every(slot => !Object.hasOwn(slot, 'teraType')));
  }
});
