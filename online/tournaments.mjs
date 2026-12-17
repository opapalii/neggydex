import {createHash, createHmac, randomInt, randomUUID, timingSafeEqual} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {formats} from './competitive.mjs';
import {canMeet} from './social.mjs';
import {buildBracket, seriesFinished} from './tournament-bracket.mjs';
import {tournamentRules, tournamentTeam, teamFingerprint} from './tournament-team.mjs';
import {seriesAt, settleBracket, tournamentSeries} from './tournament-series.mjs';
import {TrainerError} from './trainer-errors.mjs';

const registryPk = 'tournament-registry';
const registryId = 'active';
const eventPk = id => `tournament:${id}`;
const refId = id => `tournament-ref:${id}`;
const entryId = id => `entry:${id}`;
const teamId = id => `team:${id}`;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const eventPattern = /^[a-f0-9]{32}$/;
const requestPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const terminal = new Set(['cancelled', 'completed']);
const conflict = error => [409, 412].includes(Number(error.statusCode ?? error.code));
const unavailable = () => new TrainerError(404, 'El torneo no está disponible.');
const codeUnavailable = () => new TrainerError(404, 'Código inválido o caducado.');
const invalid = () => new TrainerError(400, 'Revisa los datos del torneo.');
const closed = () => new TrainerError(409, 'Las inscripciones están cerradas.');
const forbidden = () => new TrainerError(403, 'Se requiere permiso de organización.');
const create = resourceBody => ({operationType: 'Create', resourceBody});
const replace = (before, resourceBody) => ({operationType: 'Replace', id: before.id, ifMatch: before._etag, resourceBody});
const remove = id => ({operationType: 'Delete', id});
const alias = id => `Entrenador ${id.replaceAll('-', '').slice(0, 12).toUpperCase()}`;
const memberCard = entry => ({id: entry.entryId, alias: alias(entry.entryId), state: entry.state});

async function retry(change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return await change();
    } catch (error) {
      if (!conflict(error)) throw error;
      if (attempt < 7) await delay(randomInt(1, 4 * (attempt + 1)));
    }
  }
  throw new TrainerError(409, 'El torneo cambió. Vuelve a intentarlo.');
}

function utc(value) {
  if (typeof value !== 'string') return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && [new Date(time).toISOString(), new Date(time).toISOString().replace('.000Z', 'Z')].includes(value)
    ? time : NaN;
}

function creation(body) {
  const {requestId, name, visibility, format, bestOf, capacity, closesAt, startsAt, endsAt} = body;
  const title = typeof name === 'string' ? name.trim().normalize('NFC') : '';
  const dates = [closesAt, startsAt, endsAt].map(utc);
  if (Object.keys(body).length !== 9 || typeof requestId !== 'string' || !requestPattern.test(requestId) ||
    !/^[\p{L}\p{M}\p{N} ._()!¡¿?&-]{1,60}$/u.test(title) || !['public', 'private'].includes(visibility) ||
    typeof format !== 'string' || !Object.hasOwn(formats, format) || ![1, 3].includes(bestOf) ||
    !Number.isInteger(capacity) || capacity < 2 || capacity > 16 || !(dates[0] <= dates[1] && dates[1] < dates[2])) {
    throw invalid();
  }
  return {requestId: requestId.toLowerCase(), settings: {name: title, visibility, format, bestOf, capacity,
    closesAt: dates[0], startsAt: dates[1], endsAt: dates[2]}};
}

function summary(meta) {
  const {tournamentId: id, name, visibility, format, rules, bestOf, capacity, closesAt, startsAt, endsAt,
    state, confirmedCount, reason, champion} = meta;
  return {id, name, visibility, format, rules, bestOf, capacity, closesAt, startsAt, endsAt,
    state, confirmedCount, registeredCount: meta.entries.length, ...(reason ? {reason} : {}),
    ...(state === 'completed' ? {champion: champion ?? null} : {})};
}

export function createTournaments({store, social, now = Date.now, organizers = '', codeKey = ''}) {
  const allow = new Set(organizers.split(',').map(value => value.trim().toLowerCase()).filter(value => requestPattern.test(value)));
  const configured = allow.size > 0 && Buffer.byteLength(codeKey) >= 32;
  const registry = () => store.get(registryId, registryPk);
  const getMeta = id => store.get('meta', eventPk(id));
  const reference = (userId, id) => store.get(refId(id), userId);
  const getEntry = (pk, id) => store.get(entryId(id), pk);
  const acceptingEntries = meta => meta.state === 'registration_open' && now() < meta.closesAt;
  const requireOrganizer = userId => { if (!allow.has(userId)) throw forbidden(); };
  const requireOwner = (userId, meta) => {
    requireOrganizer(userId);
    if (meta.organizer !== userId) throw forbidden();
  };
  const codeDigest = code => createHmac('sha256', codeKey).update(`lookup:${code}`).digest();
  function privateCode(id) {
    const bits = createHmac('sha256', codeKey).update(`issue:${id}`).digest().readBigUInt64BE() >> 4n;
    return Array.from({length: 12}, (_, digit) => alphabet[Number((bits >> BigInt((11 - digit) * 5)) & 31n)]).join('');
  }
  function validCode(meta, code) {
    return typeof code === 'string' && /^[A-Z2-7]{12}$/.test(code) && !!meta?.codeDigest &&
      timingSafeEqual(codeDigest(code), Buffer.from(meta.codeDigest, 'hex'));
  }
  async function meet(a, b) {
    if (a === b) return true;
    const [left, right] = await Promise.all([social.get(a), social.get(b)]);
    return canMeet(left, right);
  }

  function ensureReference(userId, id, organizing = false) {
    return retry(async () => {
      const [account, existing] = await Promise.all([store.get('account', userId), reference(userId, id)]);
      if (account?.status !== 'active') throw new TrainerError(401, 'La cuenta no está disponible.');
      if (existing) return existing;
      const resource = {id: refId(id), pk: userId, type: 'tournament-ref', tournamentId: id,
        entryId: randomUUID(), organizing};
      // Account deletion either sees this reference or wins this account ETag before any tournament write.
      await store.batch(userId, [replace(account, account), create(resource)]);
      return resource;
    });
  }

  async function release(id) {
    await retry(async () => {
      const current = await registry();
      if (current?.tournamentId !== id) return;
      await store.batch(registryPk, [replace(current, {...current, tournamentId: null})]);
    });
  }

  async function cancelMeta(meta, reason, eraseOwner = false, entries) {
    entries ??= await Promise.all(meta.entries.map(id => getEntry(meta.pk, id)));
    const {codeDigest: _code, arena: _arena, ...next} = {...meta, state: 'cancelled', reason, entries: [], confirmedCount: 0};
    if (eraseOwner) delete next.organizer;
    const operations = entries.flatMap(entry => {
      const retired = replace(entry, {...entry, state: 'cancelled'});
      return ['confirmed', 'locked'].includes(entry.state) ? [retired, remove(teamId(entry.entryId))] : [retired];
    });
    await store.batch(meta.pk, [replace(meta, next), ...operations]);
    return next;
  }

  async function closeRegistration(id, organizer) {
    const result = await retry(async () => {
      const meta = await getMeta(id);
      if (meta?.publishedAt == null) throw unavailable();
      if (organizer) requireOwner(organizer, meta);
      if (meta.state !== 'registration_open') return meta;
      if (!organizer && now() < meta.closesAt) return meta;
      const entries = await Promise.all(meta.entries.map(entry => getEntry(meta.pk, entry)));
      const confirmed = entries.filter(entry => entry.state === 'confirmed').map(entry => entry.entryId);
      if (confirmed.length < 2) return cancelMeta(meta, 'not_enough_confirmed', false, entries);
      const {codeDigest: _code, ...next} = {...meta, state: 'running', entries: confirmed,
        confirmedCount: confirmed.length, closedAt: now(), bracket: buildBracket(confirmed)};
      const operations = entries.map(entry => replace(entry, {...entry, state: entry.state === 'confirmed' ? 'locked' : 'expired'}));
      await store.batch(meta.pk, [replace(meta, next), ...operations]);
      return next;
    });
    if (terminal.has(result.state)) await release(id);
    return result;
  }

  async function activeTournament() {
    const pointer = await registry();
    if (!pointer?.tournamentId) return null;
    const id = pointer.tournamentId;
    let meta = await getMeta(id);
    if (meta?.state === 'initializing') {
      meta = await retry(async () => {
        const draft = await getMeta(id);
        if (draft.state !== 'initializing') return draft;
        const published = {...draft, state: 'registration_open', publishedAt: now()};
        await store.batch(draft.pk, [replace(draft, published)]);
        return published;
      });
    }
    if (meta?.state === 'registration_open' && now() >= meta.closesAt) meta = await closeRegistration(id);
    if (!meta || terminal.has(meta.state)) {
      await release(id);
      return null;
    }
    return meta;
  }

  async function load(id) {
    if (!eventPattern.test(id)) throw unavailable();
    let meta = await getMeta(id);
    if (meta?.publishedAt == null) {
      if (meta?.state !== 'initializing') throw unavailable();
      await activeTournament();
      meta = await getMeta(id);
      if (meta?.publishedAt == null) throw unavailable();
    }
    if (meta.state === 'registration_open' && now() >= meta.closesAt) return closeRegistration(id);
    return meta;
  }

  async function enroll(meta, userId, viaCode) {
    if (viaCode) {
      if (!acceptingEntries(meta) || !await meet(userId, meta.organizer)) throw codeUnavailable();
    } else if (meta.visibility === 'private') throw unavailable();
    const existing = await reference(userId, meta.tournamentId);
    if (!existing && !acceptingEntries(meta)) throw viaCode ? codeUnavailable() : closed();
    const ref = existing ?? await ensureReference(userId, meta.tournamentId);
    return retry(async () => {
      const [current, entry] = await Promise.all([getMeta(meta.tournamentId), getEntry(meta.pk, ref.entryId)]);
      const accepting = acceptingEntries(current);
      if (viaCode && !accepting) throw codeUnavailable();
      if (entry?.userId === userId && ['registered', 'confirmed', 'locked'].includes(entry.state)) return memberCard(entry);
      if (!accepting) throw closed();
      if (entry) throw new TrainerError(409, 'Esta inscripción ya no está disponible.');
      if (current.entries.length >= current.capacity) throw new TrainerError(409, 'El torneo está lleno.');
      const resource = {id: entryId(ref.entryId), pk: meta.pk, type: 'tournament-entry',
        userId, entryId: ref.entryId, state: 'registered'};
      await store.batch(meta.pk, [replace(current, {...current, entries: [...current.entries, ref.entryId]}), create(resource)]);
      return memberCard(resource);
    });
  }

  async function membership(meta, userId) {
    const ref = await reference(userId, meta.tournamentId);
    if (!ref) return null;
    const entry = await getEntry(meta.pk, ref.entryId);
    return entry?.userId === userId ? entry : null;
  }

  async function readable(meta, userId) {
    const entry = await membership(meta, userId);
    const canManage = meta.organizer === userId && allow.has(userId);
    if (meta.visibility === 'private' && !canManage &&
      (!entry || !await meet(userId, meta.organizer ?? userId))) throw unavailable();
    return {entry, canManage};
  }

  async function setConfirmation(meta, userId, confirm, body) {
    const {entry} = await readable(meta, userId);
    if (!entry || !['registered', 'confirmed', 'locked'].includes(entry.state)) throw unavailable();
    if (!acceptingEntries(meta)) throw closed();
    let team;
    if (confirm) {
      if (meta.rules !== tournamentRules) throw new TrainerError(409, 'Las reglas del torneo ya no están disponibles.');
      if (Object.keys(body).length !== 1 || !Array.isArray(body.team) &&
        !(typeof body.teamId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(body.teamId))) throw invalid();
      let slots = body.team;
      if (body.teamId) {
        const account = await store.get('account', userId);
        if (account?.status !== 'active') throw unavailable();
        slots = account.library?.teams?.find(saved => saved.id === body.teamId)?.m.filter(Boolean);
        if (!slots) throw new TrainerError(404, 'El equipo guardado no está disponible.');
      }
      team = await tournamentTeam(slots, meta.format);
    }
    return retry(async () => {
      const [current, live] = await Promise.all([getMeta(meta.tournamentId), getEntry(meta.pk, entry.entryId)]);
      if (!acceptingEntries(current)) throw closed();
      if (live?.userId !== userId || !['registered', 'confirmed'].includes(live.state)) throw unavailable();
      if (live.state === 'confirmed' && confirm) {
        const saved = await store.get(teamId(entry.entryId), meta.pk);
        if (saved?.fingerprint !== team.fingerprint) throw new TrainerError(409, 'Desconfirma para cambiar el equipo.');
        return memberCard(live);
      }
      if (live.state === 'registered' && !confirm) return memberCard(live);
      const next = {...live, state: confirm ? 'confirmed' : 'registered'};
      const teamChange = confirm ? create({id: teamId(entry.entryId), pk: meta.pk, type: 'tournament-team', ...team})
        : remove(teamId(entry.entryId));
      await store.batch(meta.pk, [replace(current, {...current, confirmedCount: current.confirmedCount + (confirm ? 1 : -1)}),
        replace(live, next), teamChange]);
      return memberCard(next);
    });
  }

  async function withdraw(id, ref, userId, erase = false) {
    const result = await retry(async () => {
      const pk = eventPk(id);
      const [meta, entry] = await Promise.all([getMeta(id), getEntry(pk, ref.entryId)]);
      if (!erase && entry?.userId !== userId) throw unavailable();
      if (entry?.state === 'withdrawn' && (!erase || !entry.userId)) return {entry, state: meta?.state};
      if (!erase && !['registered', 'confirmed', 'locked'].includes(entry.state)) {
        throw new TrainerError(409, 'La inscripción ya ha terminado.');
      }
      const next = {id: entryId(ref.entryId), pk, type: 'tournament-entry', entryId: ref.entryId,
        state: 'withdrawn', ...(!erase ? {userId} : {})};
      const operations = [entry ? replace(entry, next) : create(next)];
      let state = meta?.state;
      if (meta?.entries?.includes(ref.entryId)) {
        const entries = meta.entries.filter(id => id !== ref.entryId);
        const confirmedCount = meta.confirmedCount - Number(['confirmed', 'locked'].includes(entry?.state));
        const updated = {...meta, entries, confirmedCount};
        if (updated.state === 'running' && updated.bracket) settleBracket(updated);
        if (updated.arena && seriesFinished(seriesAt(updated, updated.arena.series))) delete updated.arena;
        state = updated.state;
        operations.push(replace(meta, updated));
      }
      if (['confirmed', 'locked'].includes(entry?.state)) operations.push(remove(teamId(ref.entryId)));
      await store.batch(pk, operations);
      return {entry: next, state};
    });
    if (terminal.has(result.state)) await release(id);
    return memberCard(result.entry);
  }

  const competition = tournamentSeries({store, getMeta, active: activeTournament, replace, retry, now});

  return {
    configured,
    competition: {
      ...competition,
      async participant(userId, id, seriesId) {
        const meta = await load(id);
        const {entry} = await readable(meta, userId);
        const series = seriesAt(meta, seriesId);
        if (meta.state !== 'running' || entry?.state !== 'locked' || !series?.slots.includes(entry.entryId) || seriesFinished(series)) throw unavailable();
        return {id: entry.entryId, name: alias(entry.entryId), meta, series};
      },
      async eligibility(meta, series) {
        const entries = await Promise.all(series.slots.map(id => getEntry(meta.pk, id)));
        if (entries.some(entry => entry?.state !== 'locked')) return 'changed';
        const users = entries.map(entry => entry.userId);
        const accounts = await Promise.all(users.map(userId => store.get('account', userId)));
        if (accounts.some(account => account?.status !== 'active')) return 'changed';
        return await meet(...users) ? 'eligible' : 'blocked';
      },
      async teams(meta, series) {
        const teams = await Promise.all(series.slots.map(id => store.get(teamId(id), meta.pk)));
        if (teams.some(team => team?.format !== meta.format || team.rules !== meta.rules ||
          team.fingerprint !== teamFingerprint(team.roster, meta.format))) throw new Error('Plantilla de torneo no disponible.');
        return teams.map(team => team.roster);
      }
    },
    async list() {
      const current = await activeTournament();
      return {tournaments: current?.visibility === 'public' ? [summary(current)] : []};
    },
    async history(userId) {
      // Solo al abrir «Mis torneos». La referencia puede existir aunque el alta fallase.
      const refs = await store.query({
        query: 'SELECT TOP 5 c.tournamentId FROM c WHERE c.type = @type ORDER BY c._ts DESC',
        parameters: [{name: '@type', value: 'tournament-ref'}]
      }, userId);
      const recent = await Promise.all(refs.map(async ({tournamentId}) => {
        const meta = await getMeta(tournamentId);
        if (meta?.publishedAt == null) return null;
        try {
          const {entry, canManage} = await readable(meta, userId);
          if (!entry && !canManage) return null;
          return {...summary(meta), participation: entry?.state ?? 'organizer'};
        } catch (error) {
          if (error instanceof TrainerError && error.statusCode === 404) return null;
          throw error;
        }
      }));
      return {tournaments: recent.filter(Boolean).sort((a, b) => b.startsAt - a.startsAt)};
    },
    async create(userId, body) {
      requireOrganizer(userId);
      const {requestId, settings} = creation(body);
      const id = createHash('sha256').update(`${userId}:${requestId}`).digest('hex').slice(0, 32);
      const signature = createHash('sha256').update(JSON.stringify(settings)).digest('hex');
      const open = await activeTournament();
      const previous = await getMeta(id);
      if (!previous && settings.closesAt <= now()) throw invalid();
      if (previous && previous.organizer !== userId) throw unavailable();
      if (previous && previous.signature !== signature) throw new TrainerError(409, 'El identificador de solicitud ya está en uso.');
      if (previous?.publishedAt == null) {
        if (open && open.tournamentId !== id) throw new TrainerError(409, 'Ya hay un torneo abierto o en curso.');
        await ensureReference(userId, id, true);
        await retry(async () => {
          const draft = await getMeta(id);
          if (draft) {
            if (draft.organizer !== userId || terminal.has(draft.state)) throw unavailable();
            if (draft.signature !== signature) throw new TrainerError(409, 'El identificador de solicitud ya está en uso.');
            return;
          }
          await store.create({id: 'meta', pk: eventPk(id), type: 'tournament', tournamentId: id,
            organizer: userId, state: 'initializing', entries: [], confirmedCount: 0, rules: tournamentRules, signature, ...settings,
            ...(settings.visibility === 'private' ? {codeDigest: codeDigest(privateCode(id)).toString('hex')} : {})});
        });
        await retry(async () => {
          const current = await registry();
          if (current?.tournamentId === id) return;
          if (current?.tournamentId) throw new TrainerError(409, 'Ya hay un torneo abierto o en curso.');
          const pointer = {id: registryId, pk: registryPk, tournamentId: id};
          await store.batch(registryPk, [current ? replace(current, pointer) : create(pointer)]);
        });
        await activeTournament();
      }
      const meta = await load(id);
      requireOwner(userId, meta);
      const code = meta.state === 'registration_open' && meta.visibility === 'private' ? privateCode(id) : null;
      return {tournament: summary(meta), ...(validCode(meta, code) ? {code} : {})};
    },
    async detail(userId, id) {
      const meta = await load(id);
      const {entry, canManage} = await readable(meta, userId);
      const bracket = meta.bracket ? {...meta.bracket,
        entrants: meta.bracket.seeds.map(entryId => ({id: entryId, alias: alias(entryId), withdrawn: !meta.entries.includes(entryId)}))} : null;
      return {...summary(meta), canManage, entry: entry ? memberCard(entry) : null, bracket};
    },
    async join(userId, body) {
      if (Object.keys(body).length !== 1 || typeof body.code !== 'string' || !/^[A-Z2-7]{12}$/.test(body.code)) throw codeUnavailable();
      const meta = await activeTournament();
      if (!validCode(meta, body.code)) throw codeUnavailable();
      const entry = await enroll(meta, userId, true);
      return {id: meta.tournamentId, entry};
    },
    async sheets(userId, id, seriesId) {
      const meta = await load(id);
      const {entry} = await readable(meta, userId);
      const series = meta.bracket?.rounds.flat().find(series => series.id === seriesId);
      if (meta.state !== 'running' || meta.rules !== tournamentRules || entry?.state !== 'locked' ||
        !series || seriesFinished(series) || !series.slots.every(Boolean) || !series.slots.includes(entry.entryId)) throw unavailable();
      const rivalId = series.slots.find(id => id !== entry.entryId);
      const rival = await getEntry(meta.pk, rivalId);
      if (rival?.state !== 'locked') throw unavailable();
      const [own, other, account] = await Promise.all([
        store.get(teamId(entry.entryId), meta.pk), store.get(teamId(rivalId), meta.pk), store.get('account', rival.userId)
      ]);
      if (!own || !other || account?.status !== 'active' || !await meet(userId, rival.userId)) throw unavailable();
      return {sheets: [{entryId: entry.entryId, team: own.sheet}, {entryId: rivalId, team: other.sheet}]};
    },
    async change(userId, id, action, body) {
      if (!['confirm', 'reschedule'].includes(action) && Object.keys(body).length) throw invalid();
      const meta = await load(id);
      if (meta.visibility === 'private' && ['close', 'cancel', 'reschedule'].includes(action)) await readable(meta, userId);
      switch (action) {
        case 'register': return {entry: await enroll(meta, userId, false)};
        case 'confirm': return {entry: await setConfirmation(meta, userId, true, body)};
        case 'unconfirm': return {entry: await setConfirmation(meta, userId, false, body)};
        case 'withdraw': {
          const ref = await reference(userId, id);
          if (!ref) throw unavailable();
          return {entry: await withdraw(id, ref, userId)};
        }
        case 'close': return {tournament: summary(await closeRegistration(id, userId))};
        case 'reschedule': {
          const startsAt = utc(body.startsAt), endsAt = utc(body.endsAt);
          if (Object.keys(body).length !== 2 || !(startsAt < endsAt)) throw invalid();
          const next = await retry(async () => {
            const current = await getMeta(id);
            requireOwner(userId, current);
            if (current.rescheduled && current.startsAt === startsAt && current.endsAt === endsAt) return current;
            if (current.state !== 'running' || current.arena || current.rescheduled) throw closed();
            if (startsAt < now()) throw invalid();
            const series = current.bracket.rounds.flat().find(series => !seriesFinished(series));
            if (series) delete series.needsSchedule;
            const updated = {...current, startsAt, endsAt, rescheduled: true};
            await store.batch(current.pk, [replace(current, updated)]);
            return updated;
          });
          return {tournament: summary(next)};
        }
        case 'cancel': {
          const result = await retry(async () => {
            const current = await getMeta(id);
            requireOwner(userId, current);
            return terminal.has(current.state) ? current : cancelMeta(current, 'organizer_cancelled');
          });
          await release(id);
          return {tournament: summary(result)};
        }
        default: throw unavailable();
      }
    },
    async remove(userId, records) {
      for (const record of records) {
        if (!record.id.startsWith(refId(''))) continue;
        const ref = await store.get(record.id, userId);
        if (ref?.type !== 'tournament-ref') continue;
        const id = ref.tournamentId;
        if (ref.organizing) {
          await retry(async () => {
            const meta = await getMeta(id);
            if (!meta) {
              await store.create({id: 'meta', pk: eventPk(id), type: 'tournament', tournamentId: id, state: 'cancelled'});
            } else if (meta.organizer === userId) {
              if (!terminal.has(meta.state)) await cancelMeta(meta, 'organizer_removed', true);
              else {
                const {organizer, ...retired} = meta;
                await store.batch(meta.pk, [replace(meta, retired)]);
              }
            }
          });
          await release(id);
        }
        await withdraw(id, ref, userId, true);
      }
    }
  };
}
