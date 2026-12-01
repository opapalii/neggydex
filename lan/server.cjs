const http = require('node:http');
const {BlockList} = require('node:net');
const {networkInterfaces} = require('node:os');
const {randomUUID} = require('node:crypto');
const {WebSocketServer,WebSocket} = require('ws');
const serve = require('./assets.cjs');
const {Session} = require('./session.cjs');

function createServer() {
  const server=http.createServer(serve);
  const ws=new WebSocketServer({noServer:true,maxPayload:2048});
  const sockets=new Map(), session=new Session();
  const interfaces=Object.values(networkInterfaces()).flat().filter(i=>i.family==='IPv4');
  const addresses=interfaces.filter(i=>!i.internal).map(i=>i.address);
  const localNetworks=new BlockList();
  for (const nic of interfaces) {
    if (nic.cidr) localNetworks.addSubnet(nic.address,Number(nic.cidr.split('/')[1]));
  }
  server.on('upgrade',(req,socket,head)=>{
    const port=server.address().port;
    const hosts=['127.0.0.1','localhost',...addresses].map(ip=>port===80?ip:ip+':'+port);
    if (!localNetworks.check(req.socket.remoteAddress) || req.url!=='/lan' || !hosts.includes(req.headers.host) ||
        (req.headers.origin && req.headers.origin!=='http://'+req.headers.host)) return socket.destroy();
    ws.handleUpgrade(req,socket,head,client=>ws.emit('connection',client,req));
  });
  const send=(client,msg)=>{if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify(msg))};
  const publish=()=>{for(const [id,client] of sockets) if(session.players.has(id)) send(client,{...session.snapshot(id),addresses})};
  // Dos tramas pueden llegar juntas mientras el motor resuelve un turno.
  let pending=Promise.resolve();
  const enqueue=work=>{pending=pending.then(work).catch(console.error)};
  ws.on('connection',(client,req)=>{
    const id=randomUUID(), local=req.socket.remoteAddress==='127.0.0.1';
    sockets.set(id,client);
    client.alive=true;
    client.on('pong',()=>client.alive=true);
    client.on('error',()=>client.terminate());
    client.on('message',(bytes,binary)=>enqueue(async ()=>{
      try {
        if (binary) throw new Error('Se esperaba texto JSON.');
        let msg;
        try {msg=JSON.parse(bytes)} catch {throw new Error('Mensaje JSON inválido.')}
        await session.receive(id,msg,local);
        publish();
      } catch(error) {send(client,{type:'error',message:error.message})}
    }));
    client.on('close',()=>enqueue(()=>{
      const hostLeft=session.host===id;
      sockets.delete(id);
      session.leave(id);
      publish();
      if (hostLeft) {
        for(const [other,peer] of sockets) {
          if(session.players.has(other)) peer.close(1000,'El anfitrión ha cerrado la sesión.');
        }
        session.players.clear();
        session.match=null;
      }
    }));
  });
  const timer=setInterval(()=>{
    for(const client of sockets.values()) {
      if (!client.alive) client.terminate();
      else {client.alive=false;client.ping()}
    }
  },15000);
  timer.unref();
  server.on('close',()=>{clearInterval(timer);ws.close()});
  return server;
}
if(require.main===module) {
  const port=Number(process.argv[2]||3210);
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('Puerto inválido.');
  const server=createServer();
  server.on('error',e=>{console.error('No se pudo alojar la partida:',e.message);process.exitCode=1});
  server.listen(port,'0.0.0.0',()=>console.log('Anfitrión: http://127.0.0.1:'+port));
}
module.exports={createServer};
