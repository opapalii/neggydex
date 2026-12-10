import {createHash} from 'node:crypto';
import lock from '../package-lock.json' with {type: 'json'};
import {simulator, validateRoster} from './competitive.mjs';
import {TrainerError} from './trainer-errors.mjs';

export const tournamentRules = `1:${lock.packages['node_modules/@pkmn/sim'].version}`;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export function teamFingerprint(roster, format) {
  return createHash('sha256').update(JSON.stringify(canonical({rules: tournamentRules, format, roster}))).digest('hex');
}

export async function tournamentTeam(slots, format) {
  const sim = await simulator();
  const dex = sim.Dex.forFormat(format);
  let sets;
  try {
    sets = validateRoster(sim, slots, format);
  } catch (error) {
    throw new TrainerError(400, error.message);
  }
  const roster = sets.map(set => {
    const {species, name, item, ability, moves, nature, evs, ivs, level, happiness, shiny, gender} = set;
    return {
      id: dex.species.get(species).num, species, nickname: name === species ? undefined : name,
      item, ability, moves, nature, evs, ivs, level,
      happiness, shiny, gender, ...(dex.gen === 9 && set.teraType ? {teraType: set.teraType} : {})
    };
  });
  const sheet = roster.map(({species, item, ability, moves, teraType}) => ({
    species, item: item || '', ability, moves, ...(teraType ? {teraType} : {})
  }));
  return {format, rules: tournamentRules, roster, sheet, fingerprint: teamFingerprint(roster, format)};
}
