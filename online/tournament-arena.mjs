import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {TrainerError} from './trainer-errors.mjs';
import {gameNumber, nextSeries, seriesAt} from './tournament-series.mjs';
import {socialCode} from './social.mjs';

export const tournamentProtocol = 'neggydex-tournament';
const minute = 60_000;
const defaults = {tick: 1000, heartbeatGap: 8000, poll: 30_000, verify: 15_000,
  checkIn: 5 * minute, admission: 45_000, reconnect: minute, choice: 90_000,
  between: 3000, retry: 5000, bo1: 30 * minute, bo3: 45 * minute};
const expired = () => new TrainerError(409, 'El cruce aún no admite conexiones.');

export function createTournamentArena({competition, verify, session, connections, limit, now, timings}) {
  const time = {...defaults, ...timings};
  let current, opening, timer, stopped = false, tail = Promise.resolve(), ticking = false;
  let nextPoll = 0, lastTick = now();
  function enqueue(work) {
    const task = tail.then(() => stopped ? undefined : work());
    tail = task.catch(() => {});
    return task;
  }
  const reserved = () => current?.reserved ? current.seats.filter(seat => !seat.socket).length : 0;
  const capacity = () => limit - connections() - reserved();
  const bothConnected = run => run.seats.every(seat => seat.socket?.readyState === WebSocket.OPEN);
  const connected = seat => seat.socket?.readyState === WebSocket.OPEN;

  function send(seat, msg) {
    if (!connected(seat)) return;
    if (seat.socket.bufferedAmount > 256 * 1024) {
      seat.technical = true;
      seat.socket.terminate();
    } else seat.socket.send(JSON.stringify(msg));
  }

  function publish(run) {
    if (run.session?.match?.state.over && !run.resultConfirmed) return;
    for (const seat of run.seats) {
      const state = run.session?.snapshot(seat.id);
      if (!state) continue;
      const disconnected = !bothConnected(run);
      send(seat, {...state, room: run.fence, canRematch: false, disconnected,
        tournament: {id: run.id, series: run.seriesId, bestOf: run.bestOf, score: run.series.score,
          game: run.game}});
    }
  }

  function finish(run, message) {
    if (current !== run) return;
    current = null;
    nextPoll = 0;
    for (const seat of run.seats) {
      send(seat, {type: 'tournament-end', message});
      seat.socket?.close(1000);
    }
  }

  function apply(run, meta) {
    run.series = meta && seriesAt(meta, run.seriesId);
    if (!run.series) return;
    run.endsAt = meta.endsAt;
    run.phase = run.series.state;
  }

  async function commit(run, event) {
    if (current !== run) return;
    run.pending ??= {event, delay: time.retry, next: 0};
    const pending = run.pending;
    if (now() < pending.next) return;
    try {
      const meta = await competition.change(run, pending.event);
      run.pending = null;
      if (!meta || meta.arena && meta.arena.fence !== run.fence) {
        finish(run, 'El cruce ya no está disponible.');
        return;
      }
      apply(run, meta);
      if (run.phase === 'playing') {
        run.choiceUntil = now() + time.choice;
        run.nextVerify = now() + time.verify;
        for (const seat of run.seats) {
          if (connected(seat)) continue;
          seat.reconnectUntil ??= now() + time.reconnect;
          run.choiceRemaining ??= time.choice;
        }
        publish(run);
        return;
      }
      if (pending.event.kind === 'game') {
        run.resultConfirmed = true;
        publish(run);
      }
      if (run.phase === 'between_games') {
        run.nextGameAt = now() + time.between;
      } else if (run.phase !== 'admitting') {
        finish(run, run.phase === 'paused' ? 'El cruce queda en pausa.' : 'El cruce ha terminado.');
      }
    } catch (error) {
      pending.next = now() + pending.delay;
      pending.delay = Math.min(60_000, pending.delay * 2);
      if (!pending.reported) {
        pending.reported = true;
        for (const seat of run.seats) send(seat, {type: 'notice', message: 'Guardando estado del torneo. Se reintentará automáticamente.'});
      }
    }
  }

  const pause = (run, reason) => commit(run, {kind: 'pause', reason});
  const decide = (run, winner, reason) => commit(run, {kind: 'decide', winner, reason});

  async function validPair(run, validateSessions = true) {
    const meta = await competition.getMeta(run.id);
    if (meta?.arena?.fence !== run.fence || meta.state !== 'running') {
      finish(run, 'El cruce ya no está disponible.');
      return null;
    }
    apply(run, meta);
    const eligibility = await competition.eligibility(meta, run.series);
    if (eligibility === 'blocked') {
      await decide(run, null, 'unavailable');
      return null;
    }
    if (eligibility !== 'eligible') {
      await pause(run, 'unavailable');
      return null;
    }
    if (validateSessions) {
      const identities = await Promise.all(run.seats.map(seat => verify(seat.session)));
      if (identities.some((identity, index) => identity?.account.userId !== run.seats[index].userId)) {
        await pause(run, 'session');
        return null;
      }
    }
    return meta;
  }

  async function reserve(run) {
    if (!await validPair(run) || capacity() < 2) return;
    run.reserved = true;
    run.admitUntil = now() + time.admission;
    await commit(run, {kind: 'admitting'});
  }

  async function startGame(run) {
    try {
      const meta = await validPair(run);
      if (!meta || !bothConnected(run)) return;
      const teams = await competition.teams(meta, run.series);
      if (!bothConnected(run)) return;
      const game = session();
      const [host, rival] = run.seats;
      await game.receive(host.id, {type: 'create', name: host.name}, true);
      await game.receive(rival.id, {type: 'join', name: rival.name}, false);
      for (const [index, seat] of run.seats.entries()) {
        await game.receive(seat.id, {type: 'ready', ready: true, competitive: meta.format, team: teams[index]}, index === 0);
      }
      await game.receive(host.id, {type: 'start', rival: rival.id, format: meta.format}, true);
      if (!bothConnected(run)) return;
      run.session = game;
      run.resultConfirmed = false;
      run.game = gameNumber(run.series);
      run.seriesUntil ??= now() + (meta.bestOf === 1 ? time.bo1 : time.bo3);
      await commit(run, {kind: 'start', match: game.match.id});
    } catch {
      await pause(run, 'technical');
    }
  }

  async function findTurn(force = false) {
    if (current || !force && now() < nextPoll) return;
    nextPoll = now() + time.poll;
    const meta = await competition.read();
    const series = nextSeries(meta ?? {});
    if (meta?.rescheduled && !meta.arena && now() >= meta.endsAt) {
      await competition.expire(meta.tournamentId);
      return;
    }
    const recovering = !!meta?.arena && meta.arena.fence === opening?.fence;
    if (!meta || meta.arena && !recovering || !series || series.needsSchedule ||
      !recovering && (capacity() < 2 || now() < meta.startsAt || now() >= meta.endsAt)) return;
    if (await competition.eligibility(meta, series) === 'changed') return;
    if (capacity() < 2) return;
    opening = opening?.id === meta.tournamentId && opening.seriesId === series.id ? opening :
      {id: meta.tournamentId, seriesId: series.id, fence: randomUUID()};
    const opened = await competition.open(opening.id, opening.seriesId, opening.fence);
    if (!opened) { opening = null; return; }
    current = {...opening, bestOf: opened.bestOf, checkUntil: now() + time.checkIn, phase: 'check_in',
      endsAt: opened.endsAt, series: seriesAt(opened, opening.seriesId),
      seats: series.slots.map(id => ({id, socket: null}))};
    opening = null;
    if (!await validPair(current, false)) return;
    if (capacity() < 2) await pause(current, 'capacity');
  }

  async function tick(gap) {
    const run = current;
    if (!run) return findTurn();
    if (run.pending) return commit(run, run.pending.event);
    if (gap || now() >= run.endsAt || run.seats.some(seat => seat.technical)) return pause(run, 'technical');
    switch (run.phase) {
      case 'check_in': {
        if (capacity() < 2) return pause(run, 'capacity');
        const present = run.seats.filter(seat => seat.session);
        if (present.length === 2) return reserve(run);
        if (now() >= run.checkUntil) {
          if (!await validPair(run, false)) return;
          if (capacity() < 2 || present.length && !await verify(present[0].session)) return pause(run, 'technical');
          if (now() >= run.endsAt || capacity() < 2 || missedTicks()) return pause(run, 'technical');
          return decide(run, present[0]?.id ?? null, 'no_show');
        }
        break;
      }
      case 'admitting':
        if (now() >= run.admitUntil) return pause(run, 'admission');
        if (bothConnected(run)) return startGame(run);
        break;
      case 'playing':
      case 'between_games': {
        if (now() >= run.seriesUntil) return pause(run, 'series_time');
        const missing = run.seats.filter(seat => !connected(seat));
        if (missing.length === 2) return pause(run, 'technical');
        if (missing.length) {
          if (now() >= missing[0].reconnectUntil && await validPair(run)) {
            if (connected(missing[0])) return;
            if (missedTicks() || !connected(run.seats.find(seat => seat !== missing[0]))) return pause(run, 'technical');
            return decide(run, run.seats.find(seat => seat !== missing[0]).id, 'abandonment');
          }
          return;
        }
        if (run.phase === 'between_games') {
          if (now() >= run.nextGameAt) return startGame(run);
          return;
        }
        if (now() >= run.choiceUntil) {
          const late = run.seats.filter(seat => {
            const {match} = run.session.snapshot(seat.id);
            return match.request && !match.request.wait && !match.submitted;
          });
          if (!await validPair(run)) return;
          if (!bothConnected(run) || late.length !== 1 || missedTicks()) return pause(run, 'technical');
          return decide(run, run.seats.find(seat => seat !== late[0]).id, 'choice_timeout');
        }
        if (now() >= run.nextVerify && await validPair(run)) run.nextVerify = now() + time.verify;
        break;
      }
      default: finish(run, 'El cruce ya no está disponible.');
    }
  }

  function missedTicks() {
    const elapsed = now() - lastTick;
    return elapsed < 0 || elapsed > time.heartbeatGap;
  }

  function clock() {
    if (ticking) return;
    ticking = true;
    void enqueue(async () => {
      const gap = missedTicks();
      lastTick = now();
      try { await tick(gap); }
      catch {
        // If a storage read fails, prevent timeout adjudication until a pause is durable.
        if (current && !current.pending) await pause(current, 'technical');
      }
    }).finally(() => { ticking = false; });
  }

  function where(id, seriesId) {
    if (current?.id !== id || current?.seriesId !== seriesId || current.pending) throw expired();
    return current;
  }
  async function participant(identity, id, seriesId) {
    return competition.participant(identity.account.userId, id, seriesId);
  }

  return {
    reserved,
    socialChanged(documents) {
      const run = current;
      if (!run?.seats.some(seat => seat.userId && documents.some(doc => doc.id === socialCode(seat.userId)))) return;
      void enqueue(async () => {
        if (current === run && !run.pending) await validPair(run, false);
      }).catch(() => {
        if (current === run) for (const seat of run.seats) seat.technical = true;
      });
    },
    start() { timer = setInterval(clock, time.tick); timer.unref(); clock(); },
    stop() {
      stopped = true;
      clearInterval(timer);
      if (current) finish(current, 'El servicio de torneos se ha detenido.');
    },
    status(identity, id, seriesId) {
      return enqueue(async () => {
        const entry = await participant(identity, id, seriesId);
        const run = current?.id === id && current.seriesId === seriesId ? current : null;
        const seat = run?.seats.find(seat => seat.id === entry.id);
        const {meta, series} = entry;
        const state = run ? (run.pending?.event.kind === 'game' ? 'saving' : run.phase)
          : series.needsSchedule || now() >= meta.endsAt ? 'awaiting_schedule'
          : now() < meta.startsAt ? 'scheduled' : nextSeries(meta)?.id !== seriesId ? 'waiting_turn'
          : capacity() < 2 ? 'waiting_capacity' : series.state;
        return {state, score: series.score ?? [0, 0], present: !!seat?.session,
          connected: !!seat && connected(seat), until: run?.phase === 'check_in' ? run.checkUntil :
            run?.phase === 'admitting' ? run.admitUntil : seat?.reconnectUntil ?? null};
      });
    },
    checkIn(identity, id, seriesId) {
      return enqueue(async () => {
        const entry = await participant(identity, id, seriesId);
        const run = where(id, seriesId);
        const seat = run.seats.find(seat => seat.id === entry.id);
        if (run.phase === 'admitting' && seat.session === identity.session.id) return {present: true};
        if (run.phase !== 'check_in' || now() >= run.checkUntil || missedTicks() || capacity() < 2) throw expired();
        seat.session = identity.session.id;
        seat.userId = identity.account.userId;
        seat.name = entry.name;
        if (run.seats.every(seat => seat.session)) await reserve(run);
        return {present: true};
      });
    },
    ticket(identity, id, seriesId) {
      return enqueue(async () => {
        const entry = await participant(identity, id, seriesId);
        const run = where(id, seriesId);
        const seat = run.seats.find(seat => seat.id === entry.id);
        const until = run.phase === 'admitting' ? run.admitUntil : seat.reconnectUntil;
        if (!run.reserved || seat.socket || seat.claim || !until || now() >= until || missedTicks()) throw expired();
        if (run.phase === 'admitting' && seat.session !== identity.session.id) throw expired();
        seat.session = identity.session.id;
        seat.ticket = randomUUID();
        seat.ticketUntil = Math.min(until, now() + time.admission);
        return {protocol: tournamentProtocol, ticket: seat.ticket, expiresAt: seat.ticketUntil};
      });
    },
    async claim(ticket) {
      if (typeof ticket !== 'string') return null;
      const run = current;
      const seat = run?.seats.find(seat => seat.ticket === ticket);
      if (!run?.reserved || run.pending || !seat || now() >= seat.ticketUntil || seat.socket || seat.claim || missedTicks()) return null;
      seat.ticket = null;
      const claim = {run, seat};
      seat.claim = claim;
      try {
        const identity = await verify(seat.session);
        const meta = await competition.getMeta(run.id);
        if (current === run && !run.pending && now() < seat.ticketUntil && identity?.account.userId === seat.userId &&
          meta?.arena?.fence === run.fence && await competition.eligibility(meta, seriesAt(meta, run.seriesId)) === 'eligible' &&
          current === run && !run.pending && now() < seat.ticketUntil) return claim;
      } catch {
        seat.technical = true;
      }
      seat.claim = null;
      return null;
    },
    dropClaim({seat}) { seat.claim = null; },
    attach(socket, {run, seat}) {
      seat.claim = null;
      if (current !== run || seat.socket) { socket.close(1008); return; }
      const returning = !!seat.reconnectUntil;
      seat.socket = socket;
      seat.reconnectUntil = null;
      let tokens = 12, refill = now(), busy = false, alive = true;
      const heartbeat = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (!alive) socket.terminate();
        else { alive = false; socket.ping(); }
      }, 15_000);
      heartbeat.unref();
      socket.on('pong', () => { alive = true; });
      socket.on('error', () => socket.terminate());
      socket.on('close', () => {
        clearInterval(heartbeat);
        if (seat.socket !== socket) return;
        seat.socket = null;
        if (current !== run || stopped) return;
        if (run.phase === 'playing' || run.phase === 'between_games') {
          seat.reconnectUntil = now() + time.reconnect;
          run.choiceRemaining ??= Math.max(0, run.choiceUntil - now());
          if (!run.pending) publish(run);
        }
      });
      socket.on('message', async (raw, binary) => {
        tokens = Math.min(12, tokens + Math.max(0, now() - refill) * .004);
        refill = now();
        if (tokens < 1) { socket.close(1008); return; }
        tokens--;
        if (busy) { send(seat, {type: 'error', message: 'Espera la respuesta anterior.'}); return; }
        busy = true;
        try {
          await enqueue(async () => {
            if (current !== run || seat.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
            const msg = binary ? null : JSON.parse(raw);
            const game = run.session?.match;
            if (msg?.type === 'exit' && msg.room === run.fence) { socket.close(1000); return; }
            if (msg?.room !== run.fence || !game || !['action', 'concede-series'].includes(msg.type) ||
              msg.match !== game.id || msg.revision !== game.competition.revision ||
              run.phase !== 'playing' || run.pending || game.state.over || missedTicks() ||
              now() >= Math.min(run.seriesUntil, run.endsAt)) throw expired();
            if (now() >= run.choiceUntil && bothConnected(run)) throw expired();
            if (msg.type === 'concede-series') {
              if (await validPair(run)) await decide(run, run.seats.find(other => other !== seat).id, 'resign');
              return;
            }
            if (!bothConnected(run)) throw expired();
            const before = game.competition.revision;
            await run.session.receive(seat.id, msg, run.seats[0] === seat);
            if (game.state.over) {
              const event = {kind: 'game', match: game.id, winner: game.state.over === 'draw' ? null : game.sides[game.state.over],
                reason: game.state.over === 'draw' ? 'draw' : msg.kind === 'resign' ? 'game_resign' : 'played',
                revision: game.competition.revision, turn: game.state.turn, at: now()};
              // Do not publish the engine's terminal board before its result transaction.
              try { if (await validPair(run)) await commit(run, event); }
              catch { await pause(run, 'technical'); }
            } else {
              if (game.competition.revision !== before) run.choiceUntil = now() + time.choice;
              publish(run);
            }
          });
        } catch { if (seat.socket === socket) send(seat, {type: 'error', message: 'La acción no está disponible.'}); }
        finally { busy = false; }
      });
      void enqueue(async () => {
        if (current !== run || !bothConnected(run) || run.pending) return;
        if (!returning && run.phase === 'admitting') await startGame(run);
        else if (returning && await validPair(run)) {
          run.choiceUntil = now() + (run.choiceRemaining ?? time.choice);
          run.choiceRemaining = null;
          publish(run);
        }
      }).catch(() => { seat.technical = true; });
    }
  };
}
