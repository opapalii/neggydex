import {build} from 'esbuild';
await build({
  stdin:{contents:'export {Battle, Dex, Teams, TeamValidator, extractChannelMessages} from "@pkmn/sim";',resolveDir:process.cwd()},
  bundle:true,platform:'browser',format:'esm',minify:true,outfile:'assets/showdown-sim.mjs',
  banner:{js:'/*! Pokémon Showdown simulator via @pkmn/sim, MIT. See showdown-license.txt. */'}
});
