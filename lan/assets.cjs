const fs = require('node:fs');
const path = require('node:path');
const fieldAssets = [
  'dex-compare.mjs', 'atlas.css', 'dex-stats.json',
];
const files = new Set(['index.html', 'battle.js', 'lan/client.js', 'lan/session.mjs', 'lan/teams.mjs', 'lan/peer.mjs', 'online/competitive.mjs', 'lan/competitive-ui.mjs', 'assets/showdown-sim.mjs', 'assets/showdown-license.txt', 'assets/costa.png', 'assets/estadio.png', 'assets/silkscreen.ttf']);
for(const name of ['bruma.css','bruma.mjs','bruma-world.mjs','bruma-art.mjs'])files.add('assets/'+name);
for (const asset of ['marea.css', ...['costa','ciudad','pradera','caldera','umbria','hielo'].map(name=>'marea/'+name+'.webp'), 'marea/helecho.svg','marea/bosque.svg','marea/cueva.svg','marea/nocturno.svg']) files.add('assets/'+asset);
for(const name of ['relevo.css','relevo.mjs','relevo-data.mjs'])files.add('assets/'+name);
for(const name of fs.readdirSync(path.join(__dirname,'../assets/trainers')))if(/^[a-z0-9-]+\.png$/.test(name))files.add('assets/trainers/'+name);
files.add('assets/tournaments.mjs');
files.add('assets/tournaments.css');
for(const name of ['online/card-design.mjs','online/card-forms.mjs','assets/trainer-league.mjs','assets/trainer-progression.mjs','assets/trainer-session.mjs','online/progression.mjs','assets/trainer-league.css','assets/cobalt.css','assets/ranked.css','assets/ranked.mjs','assets/social.css','assets/social.mjs','assets/vendor/gsap.min.js','assets/vendor/Sortable.min.js','neggydex-blue.ico'])files.add(name);
for(const name of ['team-lab.mjs','team-lab.css','calc-lab.mjs','calc-lab.css','arena-campo.css'])files.add('assets/'+name);
const mime = {'.ico':'image/x-icon','.txt':'text/plain; charset=utf-8', '.css':'text/css', '.svg':'image/svg+xml', '.webp':'image/webp', '.html':'text/html; charset=utf-8', '.png':'image/png', '.ttf':'font/ttf'};
for (const name of fieldAssets) files.add('assets/' + name);
module.exports = function serve(req, res) {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (!files.has(name) || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : mime[path.extname(name)] || 'text/javascript');
  fs.createReadStream(path.join(__dirname, '..', name)).on('error', () => res.destroy()).pipe(res);
};
