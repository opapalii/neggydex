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
import {createProgressionResults,progressionPartition} from './progression-results.mjs';
import {createCosmosStore} from './store.mjs';
import {createRanked} from './ranked.mjs';
import {rankedFormats,rankedSeasons,searchRange} from './ranked-rules.mjs';
import {simulator,validateRoster} from './competitive.mjs';
import {canInvite,canMeet,createSocial,socialCode} from './social.mjs';
import {createTournaments} from './tournaments.mjs';
import {createTournamentArena,tournamentProtocol} from './tournament-arena.mjs';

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
  tournamentsEnabled=process.env.TOURNAMENTS_ENABLED==='true',
  tournamentOrganizers=process.env.TOURNAMENT_ORGANIZERS,
  tournamentCodeKey=process.env.TOURNAMENT_CODE_KEY,
  tournamentTimings,
  serve=empty
}={}) {
  check(Number.isInteger(limit) && limit>0,'MAX_WS_CONNECTIONS debe ser un entero positivo.');
  const trainerAvailable=trainerEnabled&&trainerStore?.enabled;
  let seasons=[];
  if(trainerAvailable){
    try{seasons=rankedSeasons(rankedSchedule)}
    catch{console.error('RANKED_SEASONS inválido. La cola Ranked queda cerrada.')}
  }
  const ranked=trainerAvailable&&createRanked({store:trainerStore,seasons,now});
  const social=trainerAvailable&&createSocial({store:trainerStore,now,presence:friendPresence,onChange:socialChanged});
  const tournaments=trainerAvailable&&createTournaments({store:trainerStore,social,now,
    organizers:tournamentOrganizers,codeKey:tournamentCodeKey});
  const tournamentApi=tournamentsEnabled&&tournaments?.configured?tournaments:null;
  const accounts=ranked&&createTrainerAccounts({store:trainerStore,anonymizeRanked:ranked.anonymize,removeSocial:social.remove,
    removeTournaments:tournaments.remove});
  const progression=accounts&&createProgression({store:trainerStore,accounts,now});
  const results=progression&&createProgressionResults(trainerStore);
  const wss=new WebSocketServer({noServer:true,maxPayload:8192,
    handleProtocols:protocols=>protocols.has(tournamentProtocol)?tournamentProtocol:protocols.values().next().value});
  const socketLimit=tournamentApi?Math.min(limit,5):limit;
  const tournamentArena=tournamentApi&&createTournamentArena({competition:tournaments.competition,
    verify:accounts.battleIdentity,limit:socketLimit,connections:()=>wss.clients.size,now,timings:tournamentTimings,
    session:()=>new Session(battle.createBattleEngine,prepareTeam,battle.battleRecorder,battle.battleRandom)});
  const trainer=accounts&&createTrainerApi({
    accounts,progression,ranked,social,tournaments:tournamentApi,tournamentArena,
    ready:()=>trainerStore.ready(),allowedOrigin:origin,trustHttpsProxy,trustAzureClientIp
  });
  const server=createServer((req,res)=>{
    if(trainer && req.url.startsWith('/api/trainer/')) return trainer(req,res);
    if(req.method!=='GET'||req.url!=='/health') return serve(req,res);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end('{"status":"ok"}');
  });
  const players=new Map(), codes=new Map(), challenges=new Map(), rooms=new Set();
  const unsaved=new Map(),rankedPending=new Map(),friendCooldowns=new Map();
  const send=(p,msg)=>{
    if(p.socket?.readyState===WebSocket.OPEN) {
      if(p.socket.bufferedAmount>256*1024){p.serverDropped=true;p.socket.terminate()}
      else p.socket.send(JSON.stringify(msg));
    }
  };
  const error=(p,message)=>send(p,{type:'error',message});
  const free=p=>p?.name && !p.room && !p.code && !p.queued && !p.rankedSearch;
  const entry=({id,name})=>({id,name});
  const canMeetPlayers=(a,b)=>a&&b&&a.contact?.type!=='social-retired'&&b.contact?.type!=='social-retired'&&
    (!a.identity||!b.identity||canMeet(a.contact,b.contact));
  const online=p=>p.socket?.readyState===WebSocket.OPEN&&players.get(p.id)===p;
  async function friendPresence(code){
    const candidates=[...players.values()].filter(p=>p.contact?.id===code&&online(p));
    for(const p of candidates){
      if(await progression.verify(p.identity)&&online(p))return {available:!!free(p)};
    }
    return null;
  }
  function assignContact(p,doc){
    if(!p.contact||(doc.revision??0)>=(p.contact.revision??0))p.contact=doc;
  }
  async function refreshContacts(a,b){
    if(a.identity&&b.identity){
      const members=await Promise.all([a,b].map(p=>social.get(p.identity.accountId)));
      [a,b].forEach((p,index)=>assignContact(p,members[index]));
    }
  }
  function socialChanged(documents){
    tournamentArena?.socialChanged(documents);
    const activePlayers=new Set([...players.values(),...[...rooms].flatMap(room=>room.people)]);
    for(const p of activePlayers){
      const doc=p.identity&&documents.find(doc=>doc.id===socialCode(p.identity.accountId));
      if(doc)assignContact(p,doc);
    }
    for(const [id,invite] of challenges){
      if(!canMeetPlayers(invite.from,invite.to)||invite.friend&&!canInvite(invite.from.contact,invite.to.contact)||
        invite.to.contact?.settings?.invites===false)challenges.delete(id);
    }
    directory();
  }
  async function friendSessions(sender,recipient){
    const [verified]=await Promise.all([Promise.all([progression.verify(sender.identity),progression.verify(recipient.identity)]),
      refreshContacts(sender,recipient)]);
    return verified.every(Boolean)&&online(sender)&&online(recipient)&&canInvite(sender.contact,recipient.contact);
  }
  function pruneChallenges() {
    const time=now();
    for(const [id,i] of challenges) if(time>=i.expires) challenges.delete(id);
  }
  function directory() {
    pruneChallenges();
    const available=[...players.values()].filter(free);
    for(const p of players.values()) {
      if(!p.name || p.room) continue;
      send(p,{type:'directory',players:available.filter(r=>r!==p&&canMeetPlayers(p,r)).map(entry),code:p.code,queued:p.queued,
        social:!!p.contact?.settings,
        ranked:p.rankedSearch?{ladder:p.rankedSearch.ladder,range:searchRange(now()-p.rankedSearch.at)}:null,
        outgoing:challenges.get(p.id)?.to.name||null,
        invites:[...challenges.values()].filter(i=>i.to===p).map(i=>i.friend?{id:i.from.id,name:i.from.contact.settings.alias,friend:true}:entry(i.from))});
    }
  }
  function clearSearch(p) {
    if(p.code) codes.delete(p.code);
    p.code=null;p.queued=false;p.rankedSearch=null;
    for(const [id,i] of challenges) if(i.from===p || i.to===p) challenges.delete(id);
  }
  function publish(room) {
    if(unsaved.has(room)||rankedPending.has(room))return;
    if(room.ranked&&room.people.every(p=>players.has(p.id)))room.rankedStarted=true;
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
      send(p,{...snapshot,host:room.host.id,room:room.id,canRematch:!room.ranked&&room.session.players.size===2&&canMeetPlayers(...room.people),
        ...(room.ranked?{ranked:{ladder:room.ranked.ladder,season:room.ranked.season,
          result:room.rankedResult?.entries[room.people.indexOf(p)]}}:{}),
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
  const recoveryRequests=new Set();
  let recoveryTimer,recovering=false,closed=false,retryDelay=5000;
  function notifyProgress(id){
    for(const room of rooms)if(room.session.match?.id===id){
      for(const player of room.people)send(player,{type:'progression'});
    }
  }
  function recover(partition){
    if(closed)return;
    if(partition!==undefined)recoveryRequests.add(partition);
    if(recovering||!recoveryRequests.size)return;
    clearTimeout(recoveryTimer);
    recovering=true;
    const requests=[...recoveryRequests];
    recoveryRequests.clear();
    void (async()=>{
      let failedAny=false;
      for(const pk of requests){
        try{
          const {more,failed}=pk===progressionPartition?await results.recover(notifyProgress):
            await results.recoverRanked(notifyProgress,pk??undefined);
          if(more||failed)recoveryRequests.add(pk);
          failedAny||=failed;
        }catch(error){
          console.error('Recuperación de progresión:',error.name);
          recoveryRequests.add(pk);
          failedAny=true;
        }
      }
      recovering=false;
      if(closed)return;
      if(failedAny){
        recoveryTimer=setTimeout(recover,retryDelay);
        recoveryTimer.unref();
        retryDelay=Math.min(retryDelay*2,60000);
      }else{
        retryDelay=5000;
        recover();
      }
    })();
  }
  if(results)server.once('listening',()=>{
    // Discover committed Ranked deliveries even when the calendar is missing or invalid.
    recoveryRequests.add(null);
    recover(progressionPartition);
  });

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
      if(recorded)recover(progressionPartition);
    }catch(error){
      if(!pending.reported){
        pending.reported=true;
        for(const player of room.people)send(player,{type:'notice',message:'Guardando el resultado de la Liga. Se reintentará automáticamente.'});
      }
      console.error('Guardado de progresión:',error.name);
    }finally{pending.saving=false}
  }
  async function persistRanked(room,pending){
    if(pending.saving||now()<(pending.retryAt??0))return;
    pending.saving=true;
    try{
      room.rankedResult=await ranked.record(pending.result);
      rankedPending.delete(room);
      room.expires=now()+roomTTL;
      if(room.rankedResult.progression)recover(room.rankedResult.pk);
      publish(room);
    }catch(error){
      pending.delay=Math.min((pending.delay??7500)*2,60_000);
      pending.retryAt=now()+pending.delay;
      if(!pending.reported){
        pending.reported=true;
        for(const p of room.people)send(p,{type:'notice',message:'Guardando el resultado Ranked. Se reintentará automáticamente.'});
      }
      console.error('Guardado Ranked:',error.name);
    }finally{pending.saving=false}
  }
  function finishRanked(room,reason){
    const at=now();
    if(at>=room.ranked.endsAt){release(room,'La temporada Ranked ha terminado.');return}
    const match=room.session.match;
    const side=match.state.over;
    const pending={result:{...room.ranked,id:match.id,reason,turns:match.state.turn,at,
      winner:side==='draw'?null:room.people.findIndex(p=>p.id===match.sides[side])}};
    rankedPending.set(room,pending);
    return persistRanked(room,pending);
  }
  function matchRanked(){
    const season=ranked&&ranked.active();
    const time=now();
    let expired=false;
    for(const player of players.values()){
      const search=player.rankedSearch;
      if(search&&(search.season!==season?.id||time-search.at>=roomTTL)){
        clearSearch(player);expired=true;send(player,{type:'notice',message:'La búsqueda Ranked ha caducado.'});
      }
    }
    const waiting=[...players.values()].filter(p=>p.rankedSearch).sort((a,b)=>a.rankedSearch.at-b.rankedSearch.at);
    let rankedRooms=[...rooms].filter(room=>room.ranked).length;
    for(const player of waiting){
      if(rankedRooms>=limit)break;
      const search=player.rankedSearch;
      if(!search)continue;
      let best,nearest=Infinity;
      for(const rival of waiting){
        const other=rival.rankedSearch;
        if(rival===player||other?.ladder!==search.ladder||!canMeetPlayers(player,rival))continue;
        const distance=Math.abs(other.rating-search.rating);
        if(distance<nearest&&distance<=Math.min(searchRange(time-search.at),searchRange(time-other.at))){
          best=rival;nearest=distance;
        }
      }
      if(best){
        pair(player,best,{season:season.id,ladder:search.ladder,format:season.formats[search.ladder],endsAt:season.end,
          players:[search.player,best.rankedSearch.player]});
        rankedRooms++;
      }
    }
    return expired||waiting.length>0;
  }
  function pair(host,guest,rankedMatch) {
    const room={id:randomUUID(),host,people:[host,guest],session:new Session(battle.createBattleEngine,prepareTeam,battle.battleRecorder,battle.battleRandom),
      queue:Promise.resolve(),expires:now()+roomTTL,ranked:rankedMatch};
    const teams=rankedMatch&&room.people.map(p=>p.rankedSearch.team);
    for(const p of room.people) {clearSearch(p);p.room=room;p.resume=p.resumable||rankedMatch?randomUUID():null}
    rooms.add(room);
    enqueue(room,async()=>{
      await refreshContacts(host,guest);
      if(!rooms.has(room)||closed)return;
      await room.session.receive(host.id,{type:'create',name:host.name},true);
      await room.session.receive(guest.id,{type:'join',name:guest.name},false);
      if(!canMeetPlayers(host,guest)){release(room,'La sala no está disponible.');return}
      if(rankedMatch){
        const identities=await Promise.all(room.people.map(player=>progression.verify(player.identity)));
        if(!identities.every((identity,index)=>identity?.account.userId===rankedMatch.players[index].id)){
          release(room,'Una sesión de entrenador ha caducado. Vuelve a conectarte para jugar Ranked.');
          return;
        }
        if(!rooms.has(room)||closed)return;
        await refreshContacts(host,guest);
        if(!rooms.has(room)||closed)return;
        if(!canMeetPlayers(host,guest)){release(room,'La sala no está disponible.');return}
        if(now()>=rankedMatch.endsAt){release(room,'La temporada Ranked ha terminado.');return}
        const format=rankedMatch.format;
        for(const [index,p] of room.people.entries()){
          await room.session.receive(p.id,{type:'ready',ready:true,team:teams[index],competitive:format},p===host);
        }
        await room.session.receive(host.id,{type:'start',format,rival:guest.id},true);
        room.expires=now()+2*roomTTL;
      }
      publish(room);
    }).catch(()=>release(room,'No se pudo abrir la sala.'));
  }
  function leaveRanked(room,p,reason,serverFailure=false){
    return enqueue(room,async()=>{
      if(!rooms.has(room)||p.room!==room||closed||rankedPending.has(room)||reason==='disconnect'&&p.socket)return;
      const match=room.session.match;
      if(match?.state.over){
        p.room=null;clearTimeout(p.disconnectTimer);p.resume=null;
        if(room.people.every(q=>q.room!==room))rooms.delete(room);
        send(p,{type:'left',message:'Has salido de la sala Ranked.'});
        directory();
        return;
      }
      if(!match||!room.rankedStarted||serverFailure||room.people.some(q=>q.serverDropped)||room.people.every(q=>!players.has(q.id))){
        release(room,'La sala Ranked se ha cerrado.');
        return;
      }
      await room.session.receive(p.id,{type:'action',match:match.id,revision:match.competition.revision,kind:'resign'},false);
      if(reason==='disconnect')match.notice='El rival no se ha reconectado a tiempo.';
      await finishRanked(room,reason);
    });
  }
  function leave(p) {
    clearSearch(p);
    const room=p.room;
    if(!room) {directory();return}
    if(room.ranked)return leaveRanked(room,p,'resign');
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
    const deadline=now()+reconnectTTL;
    p.disconnectTimer=setTimeout(()=>room.ranked?
      void leaveRanked(room,p,'disconnect',p.serverDropped||now()>deadline+5000):leave(p),reconnectTTL);
    p.disconnectTimer.unref();
    enqueue(room,()=>{if(rooms.has(room))publish(room)});
    directory();
  }

  async function restore(connection,token) {
    check(typeof token==='string' && /^[a-f0-9-]{36}$/.test(token),'La reconexión ha caducado.');
    const room=[...rooms].find(r=>r.expires>now() && r.people.some(q=>q.resume===token && q.room===r && !q.socket));
    check(room,'La reconexión ha caducado.');
    return enqueue(room,async()=>{
      const p=room.people.find(q=>q.resume===token && q.room===room && !q.socket);
      check(p && rooms.has(room) && connection.socket.readyState===WebSocket.OPEN,'La reconexión ha caducado.');
      if(room.ranked){
        check(await progression.verify(p.identity),'La reconexión ha caducado.');
        check(rooms.has(room)&&p.room===room&&room.expires>now()&&online(connection),'La reconexión ha caducado.');
      }
      clearTimeout(p.disconnectTimer);
      players.delete(connection.id);
      Object.assign(p,{socket:connection.socket,alive:true,serverDropped:false,tokens:connection.tokens,refill:now(),activity:now()});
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
      if(progression&&typeof msg.ticket==='string'){
        try{p.identity=await progression.consume(msg.ticket)}catch{p.identity=null}
      }
      if(p.identity&&social){
        try{assignContact(p,await social.get(p.identity.accountId))}catch{}
      }
      check(online(p),'La conexión ya se ha cerrado.');
      check(![...players.values()].some(q=>q.name?.toLowerCase()===name.toLowerCase()),'Ese alias está en uso.');
      p.name=name;p.resumable=msg.resume===true;directory();return;
    }
    if(msg.type==='chat'){
      const room=p.room;
      try{check(room && rooms.has(room) && msg.room===room.id && room.expires>now() && room.people.every(q=>players.has(q.id)),'Sala no disponible.');
        check(canMeetPlayers(...room.people),'El chat de esta sala no está disponible.');
        const event=room.session.chat(p.id,msg);for(const q of room.people)send(q,event);
      }catch(e){send(p,{type:'chat-error',message:e.message})}
      return;
    }
    if(msg.type==='exit'){
      check(p.room && msg.room===p.room.id,'Esa sala ya no está disponible.');
      await leave(p);return;
    }
    if(matchCommands.has(msg.type)) {
      const room=p.room;
      check(room && msg.room===room.id && room.expires>now(),'Esa sala ya no está disponible.');
      await enqueue(room,async()=>{
        check(rooms.has(room) && p.room===room && room.session.players.size===2,'El rival ha salido de la sala.');
        check(!room.ranked||msg.type==='action','Ranked usa el formato y el equipo confirmados en la cola.');
        check(msg.type==='action'||canMeetPlayers(...room.people),'La sala ya no está disponible.');
        check(!unsaved.has(room)&&!rankedPending.has(room),'El resultado todavía se está guardando.');
        if(room.ranked&&now()>=room.ranked.endsAt&&!room.session.match?.state.over){
          release(room,'La temporada Ranked ha terminado.');
          return;
        }
        check(msg.kind==='resign'||room.people.every(q=>players.has(q.id)),'Esperando la reconexión del rival.');
        const before=room.session.match?.state.over;
        await room.session.receive(p.id,msg,p===room.host);
        const match=room.session.match;
        room.expires=now()+(room.session.match&&!room.session.match.state.over?2*roomTTL:roomTTL);
        if(room.ranked&&!before&&match.state.over){
          if(!room.rankedStarted||room.people.some(player=>player.serverDropped)){
            release(room,'Combate Ranked anulado.');
            return;
          }
          await finishRanked(room,msg.kind==='resign'?'resign':'played');
          return;
        }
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
        check(target && target.host!==p && target.expires>now()&&canMeetPlayers(p,target.host),'Código inválido o caducado.');
        pair(target.host,p);
        break;
      }
      case 'ranked-queue': {
        check(ranked&&free(p),'Ranked no está disponible o ya estás buscando partida.');
        const season=ranked.active();
        check(season,'No hay una temporada Ranked activa.');
        const ladder=msg.ladder;
        check(typeof ladder==='string'&&Object.hasOwn(rankedFormats,ladder),'Formato Ranked desconocido.');
        const identity=await progression.verify(p.identity);
        check(identity,'Inicia sesión con una cuenta de entrenador para jugar Ranked.');
        const player={id:identity.account.userId,alias:p.name};
        validateRoster(await simulator(),msg.team,season.formats[ladder]);
        const rating=await ranked.score(season.id,ladder,player.id);
        check(players.has(p.id)&&free(p)&&ranked.active()?.id===season.id,'La búsqueda ya no está disponible.');
        check(![...players.values()].some(q=>q.rankedSearch?.player.id===player.id)&&
          ![...rooms].some(r=>r.ranked?.players.some((q,index)=>q.id===player.id&&r.people[index].room===r)),'Esta cuenta ya está en Ranked.');
        clearSearch(p);
        p.rankedSearch={season:season.id,ladder,player,rating,team:msg.team,at:now()};
        matchRanked();
        break;
      }
      case 'queue': {
        check(free(p),'Cancela primero la búsqueda o sala actual.');
        const rival=[...players.values()].find(q=>q.queued&&canMeetPlayers(p,q));
        if(rival) pair(rival,p);
        else {clearSearch(p);p.queued=true}
        break;
      }
      case 'challenge': {
        pruneChallenges();
        const rival=players.get(msg.to);
        check(free(p)&&rival!==p&&free(rival),'Ese jugador no está disponible.');
        await refreshContacts(p,rival);
        check(online(p)&&online(rival)&&free(p)&&free(rival)&&canMeetPlayers(p,rival)&&rival.contact?.settings?.invites!==false,
          'Ese jugador no está disponible.');
        check(!challenges.has(p.id),'Ya tienes un desafío pendiente.');
        challenges.set(p.id,{from:p,to:rival,expires:now()+MINUTE});
        break;
      }
      case 'friend-challenge': {
        pruneChallenges();
        const rival=[...players.values()].find(q=>q!==p&&q.contact?.id===msg.to&&free(q));
        check(free(p)&&rival&&canInvite(p.contact,rival.contact),'Ese entrenador no está disponible.');
        check(!challenges.has(p.id),'Ya tienes un desafío pendiente.');
        const key=p.contact.id;
        check(await friendSessions(p,rival)&&free(p)&&free(rival),'Ese entrenador no está disponible.');
        check((friendCooldowns.get(key)??-Infinity)<=now()&&
          (friendCooldowns.has(key)||friendCooldowns.size<256),'Espera antes de enviar otra invitación.');
        friendCooldowns.set(key,now()+30_000);
        challenges.set(p.id,{from:p,to:rival,friend:true,expires:now()+MINUTE});
        break;
      }
      case 'reply': {
        const invite=challenges.get(msg.from);
        check(typeof msg.accept==='boolean' && invite?.to===p && invite.expires>now(),'Ese desafío ha caducado.');
        if(msg.accept){
          if(invite.friend)check(await friendSessions(invite.from,p),'La invitación ya no está disponible.');
          else await refreshContacts(invite.from,p);
          check(challenges.get(msg.from)===invite&&invite.expires>now()&&online(p)&&online(invite.from),
            'La invitación ya no está disponible.');
        }
        challenges.delete(msg.from);
        if(msg.accept) {
          check(free(p) && free(invite.from)&&canMeetPlayers(p,invite.from)&&p.contact?.settings?.invites!==false,
            'Ese jugador no está disponible.');
          pair(invite.from,p);
        } else send(invite.from,{type:'notice',message:p.name+' rechazó el desafío.'});
        break;
      }
      default: throw Error('Mensaje desconocido.');
    }
    directory();
  }

  server.on('upgrade',async(req,socket,head)=>{
    const reject=status=>socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    if(req.url!=='/ws')return reject('404 Not Found');
    if(req.headers.origin!==(typeof origin==='function'?origin(req):origin))return reject('403 Forbidden');
    const protocols=req.headers['sec-websocket-protocol']?.split(',').map(value=>value.trim());
    if(protocols?.includes(tournamentProtocol)){
      const ticket=protocols.find(value=>value!==tournamentProtocol);
      if(!tournamentArena||protocols.length!==2||!/^[a-f0-9-]{36}$/.test(ticket??''))return reject('403 Forbidden');
      const ignoreError=()=>socket.destroy();
      socket.on('error',ignoreError);
      const claim=await tournamentArena.claim(ticket);
      socket.off('error',ignoreError);
      if(!claim)return reject('403 Forbidden');
      if(socket.destroyed||closed||wss.clients.size>=socketLimit){
        tournamentArena.dropClaim(claim);
        if(!socket.destroyed)return reject('429 Too Many Requests');
        return;
      }
      const drop=()=>tournamentArena.dropClaim(claim);
      socket.once('close',drop);
      wss.handleUpgrade(req,socket,head,client=>{socket.off('close',drop);tournamentArena.attach(client,claim)});
      return;
    }
    if(wss.clients.size+(tournamentArena?.reserved()??0)>=socketLimit)return reject('429 Too Many Requests');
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

  if(tournamentArena)server.once('listening',tournamentArena.start);
  const timer=setInterval(()=>{
    let changed=matchRanked();
    const time=now();
    for(const [room,pending] of unsaved)void persistReward(room,pending);
    for(const [room,pending] of rankedPending)void persistRanked(room,pending);
    for(const {host,expires} of codes.values()) if(time>=expires) {
      clearSearch(host);send(host,{type:'notice',message:'El código de sala ha caducado.'});changed=true;
    }
    for(const [id,expires] of friendCooldowns)if(expires<=time)friendCooldowns.delete(id);
    for(const [id,i] of challenges) if(time>=i.expires) {challenges.delete(id);changed=true}
    for(const room of rooms){
      if(rankedPending.has(room))continue;
      if(room.ranked&&time>=room.ranked.endsAt&&!room.session.match?.state.over)release(room,'La temporada Ranked ha terminado.');
      else if(time>=room.expires)release(room,'La sala ha caducado.');
    }
    if(changed) directory();
    for(const p of players.values()) {
      if(!p.alive || (time-p.activity>=(p.name?15*MINUTE:MINUTE))) p.socket.terminate();
      else {p.alive=false;p.socket.ping()}
    }
  },15000);
  timer.unref();
  server.on('close',()=>{
    closed=true;clearTimeout(recoveryTimer);
    if(tournamentArena)tournamentArena.stop();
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
