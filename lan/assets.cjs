const fs = require('node:fs');
const path = require('node:path');
const files = new Set(['index.html', 'battle.js', 'lan/client.js', 'lan/session.mjs', 'lan/teams.mjs', 'lan/peer.mjs']);
module.exports = function serve(req, res) {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (!files.has(name) || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript');
  fs.createReadStream(path.join(__dirname, '..', name)).on('error', () => res.destroy()).pipe(res);
};
