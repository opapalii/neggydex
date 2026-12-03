const fs = require('node:fs');
const path = require('node:path');
const files = new Set(['index.html', 'battle.js', 'lan/client.js', 'lan/session.mjs', 'lan/teams.mjs', 'lan/peer.mjs', 'online/competitive.mjs', 'lan/competitive-ui.mjs', 'assets/showdown-sim.mjs', 'assets/showdown-license.txt', 'assets/costa.png', 'assets/estadio.png', 'assets/silkscreen.ttf']);
for (const asset of ['marea.css', ...['costa','ciudad','pradera','caldera','umbria','hielo'].map(name=>'marea/'+name+'.webp'), 'marea/helecho.svg']) files.add('assets/'+asset);
const mime = {'.txt':'text/plain; charset=utf-8', '.css':'text/css', '.svg':'image/svg+xml', '.webp':'image/webp', '.html':'text/html; charset=utf-8', '.png':'image/png', '.ttf':'font/ttf'};
module.exports = function serve(req, res) {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (!files.has(name) || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', mime[path.extname(name)] || 'text/javascript');
  fs.createReadStream(path.join(__dirname, '..', name)).on('error', () => res.destroy()).pipe(res);
};
