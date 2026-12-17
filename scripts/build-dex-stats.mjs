import {writeFileSync} from 'node:fs';
import {Dex} from '@pkmn/sim';

// Índice nacional, forma base. Evita importar el simulador completo para filtrar.
const rows = Array(1025).fill(null);
for (const {num, forme, baseStats} of Dex.species.all()) {
  if (forme || num < 1 || num > rows.length) continue;
  if (rows[num - 1]) throw Error('Forma ambigua en el índice ' + num);
  rows[num - 1] = ['hp','atk','def','spa','spd','spe'].map(key => baseStats[key]);
}
if (rows.includes(null)) throw Error('Faltan especies en el índice');
writeFileSync(new URL('../assets/dex-stats.json', import.meta.url), '[\n'+rows.map(row => JSON.stringify(row)).join(',\n')+'\n]\n');
