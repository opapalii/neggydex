import {randomUUID} from 'node:crypto';
import {advanceBracket, seriesFinished} from './tournament-bracket.mjs';
import {tournamentRules} from './tournament-team.mjs';

export const seriesAt = (meta, id) => meta.bracket?.rounds.flat().find(series => series.id === id);
export const nextSeries = meta => meta.bracket?.rounds.flat().find(series => !seriesFinished(series));
export const gameNumber = series => 1 + (series.score ?? [0, 0]).reduce((sum, wins) => sum + wins, 0);
const receiptId = (series, game) => `game:${series}:${game}`;

export function settleBracket(meta) {
  advanceBracket(meta.bracket, meta.entries);
  const final = meta.bracket.rounds.at(-1)[0];
  if (!seriesFinished(final)) return;
  meta.state = 'completed';
  const earned = meta.bracket.rounds.flat().some(series => series.playedWinners?.includes(final.winner));
  meta.champion = final.reason === 'games' || earned ? final.winner : null;
}

// The active attempt and the compact bracket share the same ETag as registration and withdrawal.
export function tournamentSeries({store, getMeta, active, replace, retry, now}) {
  const boot = randomUUID();
  const startedAt = now();
  const read = async () => {
    const meta = await active();
    if (!meta || meta.state !== 'running') return null;
    if (!meta.arena || meta.arena.boot === boot || meta.arena.startedAt > startedAt) return meta;
    const prior = meta.arena;
    return retry(async () => {
      const current = await getMeta(meta.tournamentId);
      if (current.state !== 'running' || current.arena?.fence !== prior.fence) return current;
      const series = seriesAt(current, prior.series);
      series.state = 'paused';
      series.reason = 'restart';
      delete current.arena;
      await store.batch(current.pk, [replace(current, current)]);
      return current;
    });
  };

  function open(id, seriesId, fence) {
    return retry(async () => {
      const meta = await getMeta(id);
      const series = nextSeries(meta);
      if (meta.arena?.fence === fence && meta.arena.boot === boot) return meta;
      if (meta.state !== 'running' || meta.arena || meta.rules !== tournamentRules || series?.id !== seriesId ||
        !['queued', 'paused'].includes(series.state) || series.needsSchedule || now() < meta.startsAt || now() >= meta.endsAt) return null;
      series.state = 'check_in';
      series.score ??= [0, 0];
      delete series.reason;
      meta.arena = {series: seriesId, fence, boot, startedAt};
      await store.batch(meta.pk, [replace(meta, meta)]);
      return meta;
    });
  }

  function change({id, seriesId, fence}, event) {
    return retry(async () => {
      const meta = await getMeta(id);
      const series = seriesAt(meta, seriesId);
      const arena = meta.arena;
      let receipt;
      if (event.kind === 'game') {
        const existing = await store.get(receiptId(seriesId, event.match), meta.pk);
        if (existing) return existing.fence === fence && existing.winner === event.winner &&
          existing.reason === event.reason && existing.revision === event.revision && existing.turn === event.turn &&
          existing.at === event.at ? meta : null;
      }
      const last = meta.lastArena;
      if (last?.fence === fence && last.kind === event.kind && last.reason === event.reason && last.winner === event.winner) return meta;
      if (meta.state !== 'running' || arena?.boot !== boot || arena.fence !== fence ||
        arena.series !== seriesId || seriesFinished(series)) return null;
      switch (event.kind) {
        case 'admitting':
          if (series.state === 'admitting') return meta;
          if (series.state !== 'check_in') return null;
          series.state = 'admitting';
          break;
        case 'start':
          if (series.state === 'playing' && arena.match === event.match) return meta;
          if (!['admitting', 'between_games'].includes(series.state)) return null;
          series.state = 'playing';
          arena.match = event.match;
          break;
        case 'pause':
          series.state = 'paused';
          series.reason = event.reason;
          if (event.reason === 'admission') {
            series.admissionFailures = (series.admissionFailures ?? 0) + 1;
            if (series.admissionFailures >= 2) series.needsSchedule = true;
          }
          delete meta.arena;
          break;
        case 'decide':
          if (event.winner !== null && !series.slots.includes(event.winner)) return null;
          series.state = event.winner === null ? 'void' : 'decided';
          series.reason = event.reason;
          series.winner = event.winner;
          delete meta.arena;
          settleBracket(meta);
          break;
        case 'game': {
          if (series.state !== 'playing' || arena.match !== event.match ||
            (event.winner !== null && !series.slots.includes(event.winner))) return null;
          const number = gameNumber(series);
          receipt = {id: receiptId(seriesId, event.match), pk: meta.pk, type: 'tournament-game', fence,
            series: seriesId, match: event.match, number, winner: event.winner, reason: event.reason,
            revision: event.revision, turn: event.turn, rules: meta.rules, at: event.at};
          delete arena.match;
          series.state = 'between_games';
          if (event.winner) {
            const side = series.slots.indexOf(event.winner);
            series.score[side]++;
            series.draws = 0;
            if (event.reason === 'played') {
              series.playedWinners = [...new Set([...(series.playedWinners ?? []), event.winner])];
            }
            if (series.score[side] > meta.bestOf / 2) {
              series.state = 'decided';
              series.reason = 'games';
              series.winner = event.winner;
              delete meta.arena;
              settleBracket(meta);
            }
          } else {
            series.draws = (series.draws ?? 0) + 1;
            if (series.draws === 2 || series.draws >= 4) {
              series.state = series.draws === 2 ? 'paused' : 'void';
              series.reason = 'draw';
              delete meta.arena;
              settleBracket(meta);
            }
          }
          break;
        }
        default: throw new Error('Transición de torneo desconocida.');
      }
      if (event.kind === 'pause' || event.kind === 'decide') {
        meta.lastArena = {fence, kind: event.kind, reason: event.reason,
          ...(event.kind === 'decide' ? {winner: event.winner} : {})};
      }
      await store.batch(meta.pk, [replace(meta, meta), ...(receipt ? [{operationType: 'Create', resourceBody: receipt}] : [])]);
      return meta;
    });
  }

  function expire(id) {
    return retry(async () => {
      const meta = await getMeta(id);
      if (meta.state !== 'running' || meta.arena || !meta.rescheduled || now() < meta.endsAt) return;
      for (const series of meta.bracket.rounds.flat()) {
        if (seriesFinished(series)) continue;
        series.state = 'void';
        series.reason = 'schedule_expired';
        series.winner = null;
      }
      settleBracket(meta);
      await store.batch(meta.pk, [replace(meta, meta)]);
    });
  }

  return {read, open, change, expire, getMeta};
}
