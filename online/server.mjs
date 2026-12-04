import {createServer} from 'node:http';
import {randomInt,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {WebSocketServer,WebSocket} from 'ws';
import battle from '../battle.js';
import {Session} from '../lan/session.mjs';
import {createTeamLoader} from './data.mjs';
import {createTrainerApi} from './trainer-api.mjs';
import {createTrainerAccounts} from './accounts.mjs';
import {createProgression} from './progression-service.mjs';
import {createProgressionResults} from './progression-results.mjs';
import {createCosmosStore} from './store.mjs';
import {createRanked} from './ranked.mjs';
import {rankedSeasons} from './ranked-rules.mjs';

const MINUTE=60000;
const matchCommands=new Set(['ready','start','action','lobby']);
const check=(condition,message)=>{if(!condition) throw Error(message)};
const empty=(req,res)=>res.writeHead(404).end();

export function createOnlineServer({
  origin=process.env.ONLINE_ORIGIN||'https://neggy.dev',
  limit=Number(process.env.MAX_WS_CONNECTIONS||5),
  roomTTL=5*MINUTE,
  reconnectTTL=30_000,
  now=Date.now,
  prepareTeam=createTeamLoader(),
  trainerEnabled=process.env.TRAINER_API_ENABLED==='true' && process.env.TRAINER_SECURITY_REVIEWED==='true',
  trustHttpsProxy=!!process.env.WEBSITE_INSTANCE_ID,
  trustAzureClientIp=!!process.env.WEBSITE_INSTANCE_ID && process.env.TRAINER_TRUST_AZURE_CLIENT_IP==='true',
  trainerStore=trainerEnabled ? createCosmosStore() : null,
  rankedSchedule=process.env.RANKED_SEASONS,
  serve=empty
}={}) {
  check(Number.isInteger(limit) && limit>0,'MAX_WS_CONNECTIONS debe ser un entero positivo.');
  const accounts=trainerEnabled&&trainerStore?.enabled&&createTrainerAccounts({store:trainerStore});
  const progression=accounts&&createProgression({store:trainerStore,accounts,now});
  const results=progression&&createProgressionResults(trainerStore);
  const ranked=accounts&&createRanked({store:trainerStore,seasons:rankedSeasons(rankedSchedule),now});
  const trainer=accounts&&createTrainerApi({
    accounts,progression,ranked,
    ready:()=>trainerStore.ready(),allowedOrigin:origin,trustHttpsProxy,trustAzureClientIp
  });
  const server=createServer((req,res)=>{
    if(trainer && req.url.startsWith('/api/trainer/')) return trainer(req,res);
    if(req.method!=='GET'||req.url!=='/health') return serve(req,res);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end('{"status":"ok"}');
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:8192});
  const players=new Map(), codes=new Map(), challenges=new Map(), rooms=new Set();
  const unsaved=new Map();
  const send=(p,msg)=>{
    if(p.socket?.readyState===WebSocket.OPEN) {
      if(p.socket.bufferedAmount>256*1024) p.socket.terminate();
      else p.socket.send(JSON.stringify(msg));
    }
  };
  const error=(p,message)=>send(p,{type:'error',message});
  const free=p=>p?.name && !p.room && !p.code && !p.queued;
  const entry=({id,name})=>({id,name});
  function directory() {
    const available=[...players.values()].filter(free).map(entry);
    for(const p of players.values()) {
      if(!p.name || p.room) continue;
      send(p,{type:'directory',players:available.filter(r=>r.id!==p.id),code:p.code,queued:p.queued,
        outgoing:challenges.get(p.id)?.to.name||null,
        invites:[...challenges.values()].filter(i=>i.to===p).map(i=>entry(i.from))});
    }
  }
  function clearSearch(p) {
    if(p.code) codes.delete(p.code);
    p.code=null;p.queued=false;
    for(const [id,i] of challenges) if(i.from===p || i.to===p) challenges.delete(id);
  }
  function publish(room) {
    if(unsaved.has(room))return;
    for(const p of room.people) {
      if(p.room!==room || !players.has(p.id)) continue;
      const snapshot=room.session.snapshot(p.id);
      if(snapshot.players.length<2) {
        const missing=room.people.find(q=>q!==p);
        snapshot.players.push({...entry(missing),ready:false});
      }
      const matchPlayers=room.people;
      if(snapshot.match)for(const player of snapshot.players){
        player.presentation=matchPlayers.find(q=>q.id===player.id)?.identity?.presentation;
      }
      send(p,{...snapshot,host:room.host.id,room:room.id,canRematch:room.session.players.size===2,
        resume:p.resume??null,disconnected:room.people.some(q=>!players.has(q.id))});
    }
  }
  function release(room,message) {
    rooms.delete(room);
    for(const p of room.people) {
      if(p.room!==room) continue;
      p.room=null;clearTimeout(p.disconnectTimer);p.resume=null;
      send(p,{type:'left',message});
    }
    directory();
  }
  function enqueue(room,work) {
    const task=room.queue.then(work);
    room.queue=task.catch(()=>{});
    return task;
  }
  let recoveryTimer,recovering=false,recoveryRequested=false,closed=false,retryDelay=5000;
  function recover(){
    if(closed)return;
    recoveryRequested=true;
    if(recovering)return;
    clearTimeout(recoveryTimer);
    recovering=true;
    recoveryRequested=false;
    void results.recover(id=>{
      for(const room of rooms)if(room.session.match?.id===id){
        for(const player of room.people)send(player,{type:'progression'});
      }
    }).catch(error=>{
      console.error('Recuperación de progresión:',error.name);
      return {failed:true};
    }).then(({more,failed})=>{
      recovering=false;
      if(closed)return;
      if(recoveryRequested||more&&!failed){retryDelay=5000;recover();return}
      if(failed){
        recoveryTimer=setTimeout(recover,retryDelay);
        recoveryTimer.unref();
        retryDelay=Math.min(retryDelay*2,60000);
      }else retryDelay=5000;
    });
  }
  if(results)server.once('listening',recover);

  async function persistReward(room,pending){
    if(pending.saving)return;
    pending.saving=true;
    let recorded=false;
    try{
      if(!pending.players){
        const identities=await Promise.all(room.people.map(p=>progression.verify(p.identity)));
        pending.players=identities.map(identity=>identity?.account.userId);
      }
      const ids=pending.players;
      if(ids.every(Boolean)&&ids[0]!==ids[1]){
        await results.record(pending.id,ids,pending.winner,pending.at);
        recorded=true;
      }
      unsaved.delete(room);
      if(rooms.has(room)){
        room.expires=now()+roomTTL;
        publish(room);
      }
      if(recorded)recover();
    }catch(error){
      if(!pending.reported){
        pending.reported=true;
        for(const player of room.people)send(player,{type:'notice',message:'Guardando el resultado de la Liga. Se reintentará automáticamente.'});
      }
      console.error('Guardado de progresión:',error.name);
    }finally{pending.saving=false}
  }
  function pair(host,guest) {
    const room={id:randomUUID(),host,people:[host,guest],session:new Session(battle.createBattleEngine,prepareTeam,battle.battleRecorder,battle.battleRandom),
      queue:Promise.resolve(),expires:now()+roomTTL};
    for(const p of room.people) {clearSearch(p);p.room=room;p.resume=p.resumable?randomUUID():null}
    rooms.add(room);
    enqueue(room,async()=>{
      await room.session.receive(host.id,{type:'create',name:host.name},true);
      await room.session.receive(guest.id,{type:'join',name:guest.name},false);
      publish(room);
    }).catch(()=>release(room,'No se pudo abrir la sala.'));
  }
  function leave(p) {
    clearSearch(p);
    const room=p.room;
    if(!room) {directory();return}
    p.room=null;clearTimeout(p.disconnectTimer);p.resume=null;
    enqueue(room,()=>{
      if(!rooms.has(room)) return;
      room.session.leave(p.id);
      if(room.session.players.size===0 || !room.session.match) release(room,'El rival ha salido de la sala.');
      else {room.expires=now()+roomTTL;publish(room);directory()}
    });
  }
  function disconnect(p) {
    players.delete(p.id);
    const room=p.room;
    if(!p.resume||!room){leave(p);return}
    p.socket=null;
    p.disconnectTimer=setTimeout(()=>leave(p),reconnectTTL);
    p.disconnectTimer.unref();
    enqueue(room,()=>{if(rooms.has(room))publish(room)});
    directory();
  }

  async function restore(connection,token) {
    check(typeof token==='string' && /^[a-f0-9-]{36}$/.test(token),'La reconexión ha caducado.');
    const room=[...rooms].find(r=>r.expires>now() && r.people.some(q=>q.resume===token && q.room===r && !q.socket));
    check(room,'La reconexión ha caducado.');
    return enqueue(room,()=>{
      const p=room.people.find(q=>q.resume===token && q.room===room && !q.socket);
      check(p && rooms.has(room) && connection.socket.readyState===WebSocket.OPEN,'La reconexión ha caducado.');
      clearTimeout(p.disconnectTimer);
      players.delete(connection.id);
      Object.assign(p,{socket:connection.socket,alive:true,tokens:connection.tokens,refill:now(),activity:now()});
      players.set(p.id,p);
      publish(room);
      return p;
    });
  }

  async function handle(p,msg) {
    check(msg && typeof msg==='object' && !Array.isArray(msg) && typeof msg.type==='string','Mensaje inválido.');
    if(!p.name) {
      check(msg.type==='hello' && typeof msg.name==='string' && /^[\p{L}\p{M}\p{N} _-]{1,24}$/u.test(msg.name.trim()),'Usa un alias de 1 a 24 letras, números, espacios, guiones o guiones bajos.');
      const name=msg.name.trim().normalize('NFC');
      check(name.length<=24,'El alias puede tener hasta 24 caracteres.');
      check(![...players.values()].some(q=>q.name?.toLowerCase()===name.toLowerCase()),'Ese alias está en uso.');
      if(progression&&typeof msg.ticket==='string'){
        try{p.identity=await progression.consume(msg.ticket)}catch{p.identity=null}
      }
      p.name=name;p.resumable=msg.resume===true;directory();return;
    }
    if(msg.type==='chat'){
      const room=p.room;
      try{check(room && rooms.has(room) && msg.room===room.id && room.expires>now() && room.people.every(q=>players.has(q.id)),'Sala no disponible.');
        const event=room.session.chat(p.id,msg);for(const q of room.people)send(q,event);
      }catch(e){send(p,{type:'chat-error',message:e.message})}
      return;
    }
    if(msg.type==='exit'){
      check(p.room && msg.room===p.room.id,'Esa sala ya no está disponible.');
      leave(p);return;
    }
    if(matchCommands.has(msg.type)) {
      const room=p.room;
      check(room && msg.room===room.id && room.expires>now(),'Esa sala ya no está disponible.');
      await enqueue(room,async()=>{
        check(rooms.has(room) && p.room===room && room.session.players.size===2,'El rival ha salido de la sala.');
        check(!unsaved.has(room),'El resultado todavía se está guardando.');
        check(msg.kind==='resign'||room.people.every(q=>players.has(q.id)),'Esperando la reconexión del rival.');
        const before=room.session.match?.state.over;
        await room.session.receive(p.id,msg,p===room.host);
        const match=room.session.match;
        room.expires=now()+(room.session.match&&!room.session.match.state.over?2*roomTTL:roomTTL);
        if(results&&!before&&match?.competition&&match.state.over&&match.state.turn>=3&&
          msg.kind==='competitive'&&room.people.every(player=>player.identity)){
          const pending={id:match.id,at:now(),winner:room.people.findIndex(player=>player.id===match.sides[match.state.over])};
          unsaved.set(room,pending);
          await persistReward(room,pending);
          return;
        }
        publish(room);
      });
      return;
    }
    check(!p.room,'Ya estás en una sala.');
    switch(msg.type) {
      case 'idle':
        clearSearch(p);
        break;
      case 'private': {
        check(free(p),'Cancela primero la búsqueda o sala actual.');
        let code;
        do {code=String(randomInt(100000,1000000))} while(codes.has(code));
        clearSearch(p);
        p.code=code;codes.set(code,{host:p,expires:now()+roomTTL});
        break;
      }
      case 'code': {
        check(free(p) && typeof msg.code==='string' && /^\d{6}$/.test(msg.code),'Introduce un código de seis dígitos.');
        const target=codes.get(msg.code);
        check(target && target.host!==p && target.expires>now(),'Código inválido o caducado.');
        pair(target.host,p);
        break;
      }
      case 'queue': {
        check(free(p),'Cancela primero la búsqueda o sala actual.');
        const rival=[...players.values()].find(q=>q.queued);
        if(rival) pair(rival,p);
        else {clearSearch(p);p.queued=true}
        break;
      }
      case 'challenge': {
        const rival=players.get(msg.to);
        check(free(p) && rival!==p && free(rival),'Ese jugador no está disponible.');
        check(!challenges.has(p.id),'Ya tienes un desafío pendiente.');
        challenges.set(p.id,{from:p,to:rival,expires:now()+MINUTE});
        break;
      }
      case 'reply': {
        const invite=challenges.get(msg.from);
        check(typeof msg.accept==='boolean' && invite?.to===p && invite.expires>now(),'Ese desafío ha caducado.');
        challenges.delete(msg.from);
        if(msg.accept) {
          check(free(p) && free(invite.from),'Ese jugador no está disponible.');
          pair(invite.from,p);
        } else send(invite.from,{type:'notice',message:p.name+' rechazó el desafío.'});
        break;
      }
      default: throw Error('Mensaje desconocido.');
    }
    directory();
  }

  server.on('upgrade',(req,socket,head)=>{
    const status=req.url!=='/ws'?'404 Not Found':req.headers.origin!==(typeof origin==='function'?origin(req):origin)?'403 Forbidden':
      wss.clients.size>=limit?'429 Too Many Requests':null;
    if(status) {socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return}
    wss.handleUpgrade(req,socket,head,client=>wss.emit('connection',client));
  });
  wss.on('connection',socket=>{
    let p={id:randomUUID(),socket,name:null,room:null,code:null,queued:false,alive:true,tokens:12,refill:now(),activity:now()};
    players.set(p.id,p);
    socket.on('error',()=>socket.terminate());
    socket.on('pong',()=>p.alive=true);
    socket.on('message',async(bytes,binary)=>{
      const time=now();
      p.tokens=Math.min(12,p.tokens+(time-p.refill)*.004);p.refill=time;
      if(socket.readyState!==WebSocket.OPEN) return;
      if(p.tokens<1) {socket.close(1008,'Demasiados mensajes.');return}
      p.tokens--;
      if(p.pending) {error(p,'Espera la respuesta anterior.');return}
      p.pending=true;
      try {
        check(!binary,'Se esperaba texto JSON.');
        let msg;
        try {msg=JSON.parse(bytes)} catch {throw Error('Mensaje JSON inválido.')}
        if(!p.name && msg?.type==='resume')p=await restore(p,msg.token);
        else await handle(p,msg);
        p.activity=now();
      } catch(e) {error(p,e.message)}
      finally {p.pending=false}
    });
    socket.on('close',()=>{if(p.socket===socket)disconnect(p)});
  });

  const timer=setInterval(()=>{
    let changed=false;
    const time=now();
    for(const [room,pending] of unsaved)void persistReward(room,pending);
    for(const {host,expires} of codes.values()) if(time>=expires) {
      clearSearch(host);send(host,{type:'notice',message:'El código de sala ha caducado.'});changed=true;
    }
    for(const [id,i] of challenges) if(time>=i.expires) {challenges.delete(id);changed=true}
    for(const room of rooms) if(time>=room.expires) release(room,'La sala ha caducado.');
    if(changed) directory();
    for(const p of players.values()) {
      if(!p.alive || (time-p.activity>=(p.name?15*MINUTE:MINUTE))) p.socket.terminate();
      else {p.alive=false;p.socket.ping()}
    }
  },15000);
  timer.unref();
  server.on('close',()=>{
    closed=true;clearTimeout(recoveryTimer);
    clearInterval(timer);
    for(const room of rooms)for(const p of room.people)clearTimeout(p.disconnectTimer);
    for(const client of wss.clients) client.terminate();
    wss.close();
  });
  return server;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  createOnlineServer().listen(Number(process.env.PORT||3000),'0.0.0.0');
}
