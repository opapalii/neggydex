import {randomInt} from 'node:crypto';

const terminal = new Set(['bye', 'void', 'decided']);
export const seriesFinished = series => terminal.has(series?.state);

export function advanceBracket(bracket, active) {
  const available = new Set(active);
  const bracketsById = new Map();
  for (const series of bracket.rounds.flat()) {
    bracketsById.set(series.id, series);
    if (terminal.has(series.state)) continue;
    const slots = series.sources.map(source => {
      if (!source?.seriesId) return source?.entryId ?? null;
      const previous = bracketsById.get(source.seriesId);
      return terminal.has(previous.state) ? previous.winner : undefined;
    });
    series.slots = slots.map(slot => slot ?? null);
    if (slots.includes(undefined)) continue;
    const eligible = slots.filter(id => available.has(id));
    if (eligible.length === 2) {
      if (series.state === 'waiting_opponents') series.state = 'queued';
    } else {
      series.winner = eligible[0] ?? null;
      series.state = !series.winner ? 'void' : slots.every(Boolean) ? 'decided' : 'bye';
      series.reason = series.state === 'decided' ? 'withdrawal' : series.state;
    }
  }
  return bracket;
}

export function buildBracket(entries) {
  const seeds = [...entries];
  for (let index = seeds.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [seeds[index], seeds[other]] = [seeds[other], seeds[index]];
  }
  const size = 2 ** Math.ceil(Math.log2(seeds.length));
  const rounds = [];
  const byes = size - seeds.length;
  const seriesId = (round, slot) => `${round}:${slot + 1}`;
  let entrant = 0;
  for (let count = size / 2, round = 1; count >= 1; count /= 2, round++) {
    rounds.push(Array.from({length: count}, (_, slot) => ({
      id: seriesId(round, slot),
      sources: round === 1
        ? [{entryId: seeds[entrant++]}, slot < byes ? null : {entryId: seeds[entrant++]}]
        : [{seriesId: seriesId(round - 1, slot * 2)}, {seriesId: seriesId(round - 1, slot * 2 + 1)}],
      next: count === 1 ? null : {seriesId: seriesId(round + 1, Math.floor(slot / 2)), slot: slot % 2},
      state: 'waiting_opponents',
      winner: null
    })));
  }
  return advanceBracket({size, seeds, rounds}, entries);
}
