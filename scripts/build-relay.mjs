import {writeFileSync} from 'node:fs';
import {Dex} from '@pkmn/sim';

// Una fila por forma base. La pregunta de evolución solo usa saltos directos entre formas base.
const national=Dex.species.all().filter(s=>!s.forme&&s.num>0&&s.num<=1025).sort((a,b)=>a.num-b.num);
const ids=new Map(national.map(s=>[s.name,s.num]));
const rows=national.map((s,i)=>{
  if(s.num!==i+1)throw Error('Índice nacional incompleto');
  return [s.name,['hp','atk','def','spa','spd','spe'].map(stat=>s.baseStats[stat]),
    [...new Set(Object.values(s.abilities))],s.evos.map(name=>ids.get(name)).filter(Boolean)];
});
const output='// Generado con node scripts/build-relay.mjs\nexport default [\n'+rows.map(row=>JSON.stringify(row)).join(',\n')+'\n];\n';
writeFileSync(new URL('../assets/relevo-data.mjs',import.meta.url),output);
