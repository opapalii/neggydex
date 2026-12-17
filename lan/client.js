// Keep this version in sync with the entry URL in index.html.
import {Session} from './session.mjs?v=22';
import {LanPeer} from './peer.mjs?v=22';
import {prepareTeam} from './teams.mjs?v=22';

const el=id=>document.getElementById('lan-'+id);
const content=el('content');
const go=$('bt-go');
// El formulario de enlace debe preceder a los seis puestos en la navegación con Tab.
$('bt-team').parentElement.before(el('panel'));
const ONLINE_URL='wss://neggydex-server-cwb5gkawgpemeue7.spaincentral-01.azurewebsites.net/ws';
const onlineEndpoint=()=>['localhost','127.0.0.1'].includes(location.hostname)
  ? (location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws' : ONLINE_URL;
let socket=null,socialDirectory=null,rankedPrep=null,rankedBusy=false,rankedWaiting=false;
let peer=null, role=null, session=null, state=null, queue=Promise.resolve(), painting=Promise.resolve();
let ownId, guestId, name, shownMatch, shownRevision, chosenRevision, pending=null, retry;
const resumeKey='neggydex_battle_resume';
const notifySocial=message=>document.dispatchEvent(new CustomEvent('trainer-social-online',{detail:message}));

let chatMatch=null,unread=0;
function chatScope(match){
  el('chat').hidden=!match;
  if(match===chatMatch)return;
  chatMatch=match;unread=0;el('messages').replaceChildren();el('unread').textContent='';
  el('message').value='';el('chat').open=false;el('block').checked=false;
}
function chatEvent(msg){
  if(!['chat','chat-error'].includes(msg?.type))return false;
  if(!chatMatch)return true;
  const system=msg.type==='chat-error',own=msg.from===state?.id;
  const sender=state?.players.find(p=>p.id===msg.from);
  if(!system&&(msg.match!==chatMatch||!sender||typeof msg.text!=='string'||msg.text.length>240||(!own&&el('block').checked)))return true;
  const line=document.createElement('p'),label=document.createElement('strong');
  label.textContent=(system?'Sistema':own?'Tú':sender.name)+' · ';
  line.append(label,String(system?msg.message:msg.text).slice(0,240));
  const log=el('messages');log.append(line);if(log.children.length>60)log.firstElementChild.remove();
  log.scrollTop=log.scrollHeight;
  if(!own&&!el('chat').open&&!el('mute').checked)el('unread').textContent='('+ ++unread+')';
  return true;
}
el('mute').addEventListener('change',()=>{el('messages').setAttribute('aria-live',el('mute').checked?'off':'polite');if(el('mute').checked){unread=0;el('unread').textContent=''}});
el('chat').addEventListener('toggle',()=>{if(el('chat').open){unread=0;el('unread').textContent=''}});
el('compose').addEventListener('keydown',e=>e.stopPropagation());
el('compose').addEventListener('submit',e=>{e.preventDefault();const input=el('message');
  if(chatMatch&&input.value.trim()){send({type:'chat',match:chatMatch,text:input.value});input.value=''}
});
function sync() {
  chatScope(BT.mode==='pvp'&&state?.match&&!state.tournament&&!state.match.state.over?state.match.id:null);
  const pvp=BT.mode==='pvp';
  const me=state?.players.find(p=>p.id===state.id);
  const waiting=pending!==null;
  const offline=state&&socket&&socket.readyState!==WebSocket.OPEN;
  const link=$('bt-link');
  link.textContent=!pvp?'Práctica':!socket?'LAN':offline?'Reconectando…':state?.disconnected?'Rival sin conexión':'Online';
  link.classList.toggle('interrupted',!!(offline||state?.disconnected));
  el('room').inert=!!offline;
  el('compose').inert=!!offline;
  $('bt-team').inert=pvp && (waiting || !!me?.ready || rankedBusy || rankedWaiting);
  $('bt-format').disabled=pvp&&(waiting||!!me?.ready||!!rankedPrep);
  el('transport').disabled=!!rankedPrep;
  el('ranked-mode').hidden=!rankedPrep;
  el('ranked-start').hidden=!rankedPrep||rankedWaiting;
  el('ranked-start').disabled=rankedBusy;
  go.hidden=pvp && (!!rankedPrep||!el('panel').hidden && (!state || !!state.match));
  if(pvp) {
    go.disabled=waiting||!!offline;
    go.textContent=waiting?'Validando equipo…':me?.ready?'Editar equipo':me?'Marcar equipo como preparado':'Crear o aceptar desafío';
  }
}
function reset(status='Sin conexión') {
  // Algunos navegadores tardan en comunicar al rival el cierre del canal al salir de la página.
  if(peer&&state)try{peer.send({type:'leave'})}catch{}
  peer?.close();clearTimeout(retry);sessionStorage.removeItem(resumeKey);UI.pick({t:'abort'});
  const connection=socket;
  if(connection?.readyState===WebSocket.OPEN&&state?.room)send({type:'exit'});
  socket=null;connection?.close();socialDirectory=null;notifySocial();
  rankedPrep=null;rankedBusy=rankedWaiting=false;
  peer=null;role=null;session=null;state=null;queue=Promise.resolve();
  shownMatch=null;shownRevision=null;chosenRevision=null;pending=null;
  el('panel').hidden=true;
  el('connect').hidden=false;
  for(const id of ['signal','room','leave','outbox','inbox','copy','apply','directory']) el(id).hidden=true;
  el('out').value=el('in').value=el('code').value='';
  el('online-open').disabled=false;
  content.replaceChildren();
  el('status').textContent=status;el('error').textContent='';
  sync();
}
function lost(reason) {
  peer?.close();peer=null;
  if(state?.match) {
    if(session) {
      session.leave(guestId);
      state=structuredClone(session.snapshot(ownId));
    } else {
      const {match,id}=state;
      const side=match.sides.p===id?'p':'a';
      const b={...match.state,over:match.state.over||side};
      state={...state,match:{...match,state:b,notice:match.notice||reason}};
    }
    render();
  } else {
    reset(reason);
    el('panel').hidden=false;
    go.hidden=true;
  }
}
function reject(message) {
  pending=null;rankedBusy=false;notifySocial(message);
  el('error').textContent=message;
  sync();
  if(state?.match && !state.match.state.over) {
    $('bt-choice-error').textContent=message;
    chosenRevision=null;
    if(!UI._res && !state.match.submitted) render();
  }
}
function buildTeam(team) {
  return prepareTeam(team,{
    species:id=>all[id-1]?.id===id,excluded:EXCL,allowedStatus:STATUS_OK,
    heldItem:async (key,id)=>key.startsWith('mega:')?(await getMegas(id)).includes(key.slice(5)):
      key.startsWith('type:')?Object.hasOwn(TYPE_ITEMS,key.slice(5)):COMP.some(([k])=>k===key),
    makeMon:(...args)=>BD.mon(...args)
  });
}

function command(id,msg) {
  const current=peer;
  queue=queue.then(async()=>{
    if(!current || current!==peer) return;
    if(msg?.type==='chat'){
      try{const event=session.chat(id,msg);current.send(event);chatEvent(event)}
      catch(e){const error={type:'chat-error',message:e.message};if(id===guestId)current.send(error);else chatEvent(error)}
      return;
    }
    try {
      await session.receive(id,msg,id===ownId);
    } catch(e) {
      if(current!==peer) return;
      if(id===guestId) current.send({type:'error',message:e.message});
      else reject(e.message);
      return;
    }
    if(current!==peer) return;
    if(session.players.has(guestId)) {
      current.send(session.snapshot(guestId));
      state=structuredClone(session.snapshot(ownId));render();
    }
  }).catch(()=>{if(current===peer) lost('Se perdió la conexión con el rival.')});
}
function send(msg) {
  if(socket) {
    if(socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({...msg,room:state?.room}));
  } else if(session) command(ownId,msg);
  else {
    try {peer.send(msg)} catch {lost('El canal LAN está cerrado.')}
  }
}
function createPeer() {
  const current=new LanPeer({
    open:()=>{
      el('status').textContent='Canal abierto. Entrando al lobby…';
      if(role==='guest') current.send({type:'join',name});
    },
    message:msg=>{
      if(msg?.type==='leave'&&state){lost('El rival se ha desconectado.');return}
      if(session) {command(guestId,msg);return}
      if(msg?.type==='error' && typeof msg.message==='string') {reject(msg.message);return}
      if(chatEvent(msg))return;
      if(!validState(msg)) throw Error('Estado inválido.');
      state=msg;render();
    },
    closed:reason=>{if(peer===current) lost(reason)}
  });
  peer=current;
  return current;
}
function input(label,button) {
  el('in-label').textContent=label;el('apply').textContent=button;
  el('inbox').hidden=el('apply').hidden=false;
  el('apply').disabled=false;
}
function output(label,code) {
  el('out-label').textContent=label;el('out').value=code;
  el('outbox').hidden=el('copy').hidden=false;
}
function begin(as) {
  name=el('name').value.trim();el('error').textContent='';
  if(!name) {el('error').textContent='Escribe un alias.';return}
  if(!window.isSecureContext || !window.RTCPeerConnection) {
    el('error').textContent='Abre Neggydex en HTTPS con un navegador compatible con WebRTC.';return;
  }
  role=as;el('connect').hidden=true;el('signal').hidden=el('leave').hidden=false;
  if(as==='guest') {
    el('status').textContent='Esperando la oferta del anfitrión.';
    input('Código de oferta','Generar respuesta');return;
  }
  ownId=crypto.randomUUID();guestId=crypto.randomUUID();
  session=new Session(createBattleEngine,buildTeam,battleRecorder,battleRandom);
  let current;
  try {current=createPeer()} catch {lost('Este navegador no pudo abrir una conexión WebRTC.');return}
  command(ownId,{type:'create',name});
  el('status').textContent='Preparando la oferta…';
  current.offer().then(code=>{
    if(current!==peer) return;
    output('Oferta para tu rival',code);input('Código de respuesta','Conectar');
    el('status').textContent='Comparte la oferta y pega aquí la respuesta del rival.';
  }).catch(e=>{if(current===peer) lost(e.message)});
}
el('apply').onclick=async()=>{
  el('error').textContent='';
  el('apply').disabled=true;
  const host=role==='host';
  let current=peer;
  try {
    if(!host) current=createPeer();
    const code=el('in').value;
    if(host) await current.accept(code);
    else {
      const answer=await current.answer(code);
      if(current!==peer) return;
      output('Respuesta para el anfitrión',answer);
    }
    if(current!==peer) return;
    el('inbox').hidden=el('apply').hidden=true;
    if(!state) el('status').textContent=host?'Conectando con el rival…':'Comparte la respuesta y espera a que el anfitrión conecte.';
  } catch(e) {
    if(current!==peer) return;
    if(!host) {current?.close();peer=null}
    el('error').textContent=e instanceof DOMException?'No se pudo usar el código. Comprueba que pertenece a esta partida.':e.message;
    el('apply').disabled=false;
  }
};
el('copy').onclick=async()=>{
  try {await navigator.clipboard.writeText(el('out').value);el('status').textContent='Código copiado. Compártelo con tu rival.'}
  catch {el('out').select();el('status').textContent='Copia el código seleccionado.'}
};
el('create').onclick=()=>begin('host');
el('join').onclick=()=>begin('guest');
el('leave').onclick=()=>{reset();go.focus()};
window.addEventListener('pagehide',()=>{if(!socket)reset()});


function add(tag,text,parent=content) {
  const node=document.createElement(tag);
  node.textContent=text;
  parent.append(node);
  return node;
}
function button(label,action,disabled=false,parent=content) {
  const b=add('button',label,parent);
  b.className='btn alt';
  b.disabled=disabled;
  b.onclick=action;
}
async function start() {
  if(!state) {
    el('panel').hidden=false;
    sync();
    el('name').focus();
    return;
  }
  const lobby=state;
  const ready=!state.players.find(p=>p.id===state.id).ready;
  const format=$('bt-format').value,competitive=format.startsWith('gen')?format:null;
  const team=competitive&&ready?(await loadCompetitive()).rosterForBattle(format,BT.team):
    BT.team.filter(s=>s?.mv.length).map(s=>({id:s.id,moves:s.mv.map(m=>m.slug),item:s.item}));
  if(!state||state.id!==lobby.id||state.host!==lobby.host||state.room!==lobby.room||state.match)return;
  if(ready && !team.length) {
    $('bt-err').textContent='Añade al menos un Pokémon con un movimiento.';
    return;
  }
  $('bt-err').textContent='';
  pending=ready;sync();
  send({type:'ready',ready,team,competitive});
}

function render() {
  const current=state;
  el('directory').hidden=true;
  const me=current.players.find(p=>p.id===current.id);
  rankedBusy=rankedWaiting=false;
  if(pending===me.ready) pending=null;
  el('error').textContent='';sync();
  if(current.match) {
    painting=painting.then(()=>{if(state?.match?.id===current.match.id) return showMatch(current)}).catch(()=>{
      reset('No se pudo mostrar el combate.');
      btShowPrep();
      el('panel').hidden=false;
      sync();
    });
    return;
  }
  if(shownMatch) btShowPrep();
  shownMatch=null;
  const {id,host,players}=current;
  el('signal').hidden=el('connect').hidden=true;
  el('room').hidden=false;el('leave').hidden=false;
  el('status').textContent=(socket?'Online':'Conectado')+' · '+(id===host?'Anfitrión':'Invitado');
  content.replaceChildren();
  add('h3','Lobby');
  const list=add('ul','');
  for(const p of players) {
    const row=add('li',p.name+(p.id===host?' · Anfitrión':'')+(p.ready?' · Preparado':' · Eligiendo equipo'),list);
    row.dataset.ready=p.ready;
  }
  if(id===host) {
    const rival=players.find(p=>p.id!==id);
    button('Iniciar partida',()=>send({type:'start',rival:rival.id,format:$('bt-format').value}),!me.ready || !rival?.ready);
  }
}

function commandFor(match,kind,actions,choice){
  send({type:'action',kind,actions,choice,turn:match.state.turn,revision:match.revision,match:match.id});
}
function waitForRival(match,text){
  $('bt-feed').textContent=text;
  UI.lock();
  if(match.submitted&&!state.disconnected&&match.canCancel!==false)button('Cancelar selección',()=>{
    chosenRevision=null;UI.lock();commandFor(match,'cancel');
  },false,$('bt-ctl'));
  button('🏳️ Rendirse',()=>{if(confirm('¿Rendirte?'))commandFor(match,'resign')},false,$('bt-ctl'));
}
function choose(match,relative){
  UI.choose(match.replacement?match.required.map(relative):undefined,match.replacement).then(({t,actions})=>{
    if(t==='abort'||state?.match?.id!==match.id||state.match.revision!==match.revision)return;
    chosenRevision=match.revision;
    $('bt-choice-error').textContent='';
    waitForRival(match,'Esperando al rival…');
    commandFor(match,t,actions?.map(ac=>({...ac,slot:relative(ac.slot),target:ac.target&&relative(ac.target)})));
  });
}

function renderTitles(id,players,matchId){
  const strip=$('arena-titles');strip.replaceChildren();
  const current=socket;
  void loadProgress().then(ui=>{
    if(current!==socket||state?.match?.id!==matchId)return;
    for(const player of players){
      const look=current?player.presentation:player.id===id?trainerLook:null;
      const title=ui.presentationTitle(look?.title);
      if(!title&&!look?.trainer)continue;
      const item=document.createElement('span');
      if(look?.style==='league-intro')item.className='league-match-intro';
      if(typeof look?.trainer==='string'&&/^[a-z0-9-]{1,48}$/.test(look.trainer)){
        const avatar=new Image(32,32);avatar.src='assets/trainers/'+look.trainer+'.png';avatar.alt='';
        avatar.onerror=()=>avatar.remove();item.append(avatar);
      }
      item.append(player.name+(title?' / '+title:''));
      strip.append(item);
    }
  }).catch(()=>{});
}
async function showMatch({id,players,match,disconnected,ranked,tournament}){
  const next=match.state,own=match.sides.p===id?'p':'a';
  const relative=s=>own==='p'?s:(s[0]==='p'?'a':'p')+s.slice(1);
  const first=shownMatch!==match.id, changed=shownRevision!==match.revision;
  const valid=()=>state?.match?.id===match.id&&(!socket||socket.readyState===WebSocket.OPEN);
  if(!first && B.over) {
    if(!peer && (!socket || !state.canRematch)) $('bt-res').querySelector('[onclick="btAgain()"]')?.remove();
    return;
  }
  if(first||changed||next.over||disconnected||match.submitted){$('bt-choice-error').textContent='';UI.pick({t:'abort'})}
  if(first){
    shownMatch=match.id;
    chosenRevision=null;
    B.trainer=null;
    showBattleState(next,own);
    UI.open();
    if(tournament)UI.log(`Torneo · Juego ${tournament.game} · BO${tournament.bestOf}`);
    for(const slot of ['p','a'].flatMap(BE.slots)){
      UI.hudEl(relative(slot)).querySelector('.hud-side').textContent=players.find(p=>p.id===match.sides[teamOf(slot)])?.name||'';
    }
    renderTitles(id,players,match.id);
    await paintBattleState(true);
    for(const slot of ['p','a'].flatMap(BE.slots)){
      const mon=BE.act(slot);
      if(mon&&!mon.fainted)UI.log(BE.nm(mon,slot)+' entra al combate.');
    }
    if(match.revision===0)await UI.replay(match.events.filter(([type])=>type==='say'),relative,valid);
    if(next.turn||!match.competitive)UI.turnHeader(Math.max(1,next.turn));
  } else if(changed){
    if(match.competitive&&next.turn&&!B.turn)$('ar').removeAttribute('data-preview');
    if(match.revision===shownRevision+1)await UI.replay(match.events,relative,valid);
    else UI.log('Partida sincronizada tras la reconexión.');
    if(!valid())return;
    if(match.revision!==shownRevision+1){
      showBattleState(next,own);await paintBattleState(true);
    }
  }
  if(!valid())return;
  shownRevision=match.revision;
  if(changed||next.over) {
    showBattleState(next,own);
    await paintBattleState();
  }
  if(B.over) {
    UI.lock();
    if(match.notice)await UI.say(match.notice);
    await UI.result(B.over,{message:match.notice|| (B.over==='draw'?'El desafío terminó en empate.':B.over==='p'?'Has ganado el desafío.':'Tu rival ha ganado el desafío.'),againLabel:peer || (socket && state?.canRematch)?'Volver al lobby':null});
    if(tournament&&valid())add('p',`Serie ${tournament.score.join('–')}`,$('bt-res').querySelector('.rc'));
    if(ranked?.result&&valid()){
      const {showRankedResult}=await import('../assets/ranked.mjs');
      if(!valid())return;
      showRankedResult($('bt-res').querySelector('.rc'),ranked.result);
      button('Ver clasificación',()=>{btMenu();view('ranked')},false,$('bt-res').querySelector('.row2'));
    }
  } else if(disconnected || match.request?.wait || match.submitted || chosenRevision===match.revision || match.replacement&&!match.required.length) {
    waitForRival(match,disconnected?'Esperando la reconexión del rival…':match.replacement&&!match.required.length?'El rival está eligiendo un sustituto…':'Esperando al rival…');
  } else if(!UI._res) {
    if(match.competitive){
      const {chooseCompetitive}=await loadCompetitive();
      if(!valid()||state.match.revision!==match.revision||state.disconnected)return;
      void chooseCompetitive(match).then(({t,choice})=>{
        if(t==='abort'||state?.match?.id!==match.id||state.match.revision!==match.revision)return;
        chosenRevision=match.revision;
        waitForRival(match,'Esperando al rival…');
        commandFor(match,t,undefined,choice);
      }).catch(e=>reject(e.message));
    }else{
      if(!match.replacement)UI.turnHeader(B.turn+1);
      choose(match,relative);
    }
  }
}

const slug=value=>typeof value==='string' && /^[a-z0-9-]{1,60}$/.test(value);
const hp=value=>Number.isInteger(value) && value>=0 && value<=10000;
const slot=value=>['p','p2','a','a2'].includes(value);
function validMove(v){
  return v && slug(v.slug) && Object.hasOwn(TYPES,v.t) && Object.hasOwn(CAT,v.c) && hp(v.p) && hp(v.pp) && hp(v.max) &&
    (v.a==null || hp(v.a)) && typeof v.n==='string';
}
function validMon(m){
  return m && Number.isInteger(m.id) && all[m.id-1]?.id===m.id &&
    typeof m.name==='string' && Number.isInteger(m.lv) && hp(m.hp) && hp(m.maxHp) && m.maxHp>0 && m.hp<=m.maxHp &&
    Array.isArray(m.types) && m.types.length>0 && m.types.length<=2 && m.types.every(t=>Object.hasOwn(TYPES,t)) &&
    (m.status==null || Object.hasOwn(STL,m.status)) && m.stg &&
    (!m.mega || (slug(m.mega.key) && slug(m.mega.form) && Number.isInteger(m.mega.id) && typeof m.mega.label==='string')) &&
    Array.isArray(m.mv) && m.mv.length<=4 && m.mv.every(validMove);
}
function validSide(side,doubles,own){
  return Array.isArray(side?.team) && side.team.length>0 && side.team.length<=6 && Number.isInteger(side.i) && validMon(side.team[side.i]) &&
    (!doubles||Number.isInteger(side.j)&&side.j!==side.i&&validMon(side.team[side.j])) &&
    side.team.every(m=>!own&&m?.hidden===true||validMon(m));
}
function validEvent(e) {
  if(!Array.isArray(e)) return false;
  const [type,s,arg,data]=e;
  if(type==='say')return typeof s==='string';
  if(type==='turn')return hp(s);
  if(type==='field')return s&&typeof s==='object'&&Object.values(s).every(e=>typeof e?.label==='string'&&slug(e.slug));
  if(!slot(s))return false;
  switch(type) {
    case 'switchIn': return Number.isInteger(arg) && arg>=0 && arg<6 && validMon(data);
    case 'hit': return hp(arg) && Number.isFinite(data?.eff) && (data.dmg==null||hp(data.dmg));
    case 'hp': return hp(arg);
    case 'megaAnim': return validMon(arg);
    case 'detail': case 'transform':
      return arg&&typeof arg==='object'&&!Array.isArray(arg)&&Object.keys(arg).every(key=>
        ['shownAbility','shownItem','revealedMoves','name','key','types','lv','visualForm','tera','zPower'].includes(key))&&
        (!arg.types||arg.types.every(t=>Object.hasOwn(TYPES,t)));
    case 'hud': return (arg==null || Object.hasOwn(STL,arg))&&data&&typeof data==='object';
    case 'attack': return slug(arg?.slug)&&Object.hasOwn(TYPES,arg.t)&&Object.hasOwn(CAT,arg.c)&&slot(data);
    case 'miss': return slot(arg);
    case 'pop': return typeof arg==='string' && typeof data==='string';
    default: return ['faint','leave','enter'].includes(type);
  }
}
function validState(msg,online=false){
  if(msg?.type!=='state' || !Array.isArray(msg.players) || msg.players.length!==2 ||
     (!online && msg.id===msg.host) || ![msg.id,msg.host].every(id=>typeof id==='string' &&
       msg.players.some(p=>p?.id===id && typeof p.name==='string' && p.name.length<=24 && typeof p.ready==='boolean'))) return false;
  const m=msg.match;
  if(!m)return true;
  const doubles=m.state?.format==='doubles';
  const common=typeof m.id==='string'&&m.sides?.p===msg.host&&m.sides?.a===msg.players.find(p=>p.id!==msg.host)?.id&&
    typeof m.notice==='string'&&typeof m.submitted==='boolean'&&hp(m.state?.turn)&&hp(m.revision)&&
    [null,'p','a','draw'].includes(m.state.over)&&['singles','doubles'].includes(m.state.format)&&Array.isArray(m.events)&&m.events.every(validEvent);
  if(!common)return false;
  if(m.competitive){
    const board=s=>Array.isArray(s?.team)&&s.team.length<=2&&s.team.every(x=>x==null||validMon(x))&&hp(s.remaining)&&
      Array.isArray(s.preview)&&s.preview.length<=6&&s.preview.every(x=>all[x?.id-1]?.id===x.id&&typeof x.name==='string');
    return /^gen[79][a-z0-9]+$/.test(m.competitive)&&m.state.competitive===true&&board(m.state.p)&&board(m.state.a)&&
      (m.request===null||typeof m.request==='object'&&typeof m.request.side?.name==='string'&&Array.isArray(m.request.side?.pokemon));
  }
  return validSide(m.state.p,doubles,msg.id===msg.host)&&validSide(m.state.a,doubles,msg.id!==msg.host)&&
    typeof m.replacement==='boolean'&&Array.isArray(m.required)&&m.required.every(slot);
}

function changeTransport() {
  const online=el('transport').value==='online';
  el('local-controls').hidden=online;
  el('online-open').hidden=!online;
}
el('transport').onchange=changeTransport;
changeTransport();

function onlineLeft(message,closed=false) {
  const wasInArena=!$('bt-game').hidden;
  chatScope(null);state=null;shownMatch=null;shownRevision=null;chosenRevision=null;pending=null;
  UI.pick({t:'abort'});UI.lock();
  el('room').hidden=true;
  if(closed) {
    reset(message);el('panel').hidden=false;sync();
  } else {
    el('status').textContent=message;sync();
  }
  if(wasInArena) painting=painting.then(()=>{if(!state?.match) btShowPrep()});
}

function showDirectory(msg) {
  if(state) return;
  socialDirectory=msg;notifySocial();
  if(!el('connect').hidden || el('status').textContent==='Conectando…') el('status').textContent='Conectado online';
  el('connect').hidden=el('room').hidden=true;
  el('directory').hidden=el('leave').hidden=false;
  rankedWaiting=!!msg.ranked;
  if(rankedWaiting)rankedBusy=false;
  const waiting=!!msg.code || msg.queued || !!msg.outgoing || rankedWaiting;
  el('waiting').hidden=!waiting;
  el('copy-room').hidden=!msg.code;
  for(const id of ['casual','private','code'])el(id).disabled=waiting;
  el('code-form').querySelector('button').disabled=waiting;
  // A trainer with a pending outgoing challenge can still answer an incoming one.
  el('search').hidden=!!rankedPrep || !!msg.code || msg.queued || rankedWaiting;
  el('wait-note').textContent=msg.ranked?'Buscando Ranked · ±'+msg.ranked.range+' ELO':msg.code?'Código de sala: '+msg.code:msg.queued?'Buscando partida…':
    msg.outgoing?'Desafiaste a '+msg.outgoing+'.':'';
  sync();
  if(rankedPrep)return;
  const list=el('available');
  list.replaceChildren();
  if(!msg.players.length) add('li','No hay otros jugadores disponibles.',list);
  for(const p of msg.players) {
    const row=add('li',p.name+' ',list);
    button('Desafiar',()=>send({type:'challenge',to:p.id}),waiting,row);
  }
  const invites=el('invites');
  invites.replaceChildren();
  for(const p of msg.invites) {
    const row=add('p',p.name+' te desafía. ',invites);
    button('Aceptar',()=>send({type:'reply',from:p.id,accept:true}),false,row);
    button('Rechazar',()=>send({type:'reply',from:p.id,accept:false}),false,row);
  }
}
el('copy-room').onclick=async()=>{
  const code=socialDirectory?.code;
  if(!code)return;
  try{await navigator.clipboard.writeText(code);toast('Código de sala copiado.')}
  catch{toast('Selecciona el código para copiarlo manualmente.')}
};
function connectOnline(alias,token,deadline=Date.now()+25_000,tournament){
  const current=tournament?new WebSocket(onlineEndpoint(),[tournament.protocol,tournament.ticket]):new WebSocket(onlineEndpoint());
  let ended=false,restoring=!!token;
  socket=current;socialDirectory=null;notifySocial();
  current.onopen=async()=>{
    if(tournament){el('status').textContent='Esperando al rival del torneo…';return}
    let ticket;
    if(!token)try{ticket=await trainerBattleTicket?.()}catch{el('status').textContent='Conectado como invitado'}
    if(current===socket)send(token?{type:'resume',token}:{type:'hello',name:alias,resume:true,ticket});
  };
  current.onmessage=({data})=>{
    if(current!==socket)return;
    try {
      const msg=JSON.parse(data);
      if(tournament&&msg.type==='tournament-end'){
        ended=true;UI.pick({t:'abort'});UI.lock();el('status').textContent=msg.message;
        if(state?.match&&!state.match.state.over)$('bt-feed').textContent=msg.message;
        return;
      }
      if(chatEvent(msg))return;
      if(msg.type==='progression'){void loadProgress().then(ui=>ui.refresh()).catch(()=>{});return}
      if(msg.type==='directory') {
        el('error').textContent='';showDirectory(msg);
      } else if(msg.type==='notice'){el('status').textContent=msg.message;notifySocial(msg.message)}
      else if(msg.type==='left'){sessionStorage.removeItem(resumeKey);onlineLeft(msg.message)}
      else if(msg.type==='error') {
        if(token&&msg.message.includes('reconexión ha caducado')){
          socket=null;current.close();sessionStorage.removeItem(resumeKey);onlineLeft(msg.message,true);return;
        }
        if(el('directory').hidden && !state) {
          socket=null;current.close();el('online-open').disabled=false;
          el('status').textContent='Sin conexión';
        }
        reject(msg.message);
      } else if(validState(msg,true)) {
        if(msg.resume)sessionStorage.setItem(resumeKey,msg.resume);
        if(restoring){
          // Solo la instantánea del servidor confirma una selección enviada justo antes del corte.
          restoring=false;chosenRevision=null;pending=null;
          if(msg.match&&shownMatch===msg.match.id)UI.log('Conexión recuperada.','field');
        }
        if(tournament&&msg.match&&!msg.disconnected)tournament.reconnecting=false;
        state=msg;socialDirectory=null;
        if(curView==='social')view('battle');
        notifySocial();render();
      } else throw Error('Estado inválido.');
    } catch {socket=null;current.close();onlineLeft('No se pudo leer la respuesta del servidor.',true)}
  };
  current.onclose=()=>{
    if(current!==socket)return;
    if(tournament){
      if(ended){
        socket=null;
        if(!state?.match)onlineLeft(el('status').textContent,true);
        return;
      }
      UI.pick({t:'abort'});UI.lock();
      $('bt-feed').textContent='Reconectando al torneo…';
      const until=state?.match?tournament.reconnecting?deadline:Date.now()+58_000:deadline;
      const renew=async()=>{
        if(current!==socket)return;
        if(Date.now()>=until){onlineLeft('Volvió a cerrarse la conexión al torneo.',true);return}
        try{
          const next=await tournament.renew();
          if(current===socket)connectOnline('',null,until,{...tournament,...next,reconnecting:true});
        }catch{if(current===socket)retry=setTimeout(renew,2500)}
      };
      retry=setTimeout(renew,700);
      return;
    }
    const saved=sessionStorage.getItem(resumeKey);
    // El plazo de gracia empieza con cada corte, sin ampliarse entre intentos fallidos.
    const until=restoring?deadline:Date.now()+25_000;
    if(!saved||Date.now()>=until){
      onlineLeft('Se cerró la conexión. La sala puede haber caducado.',true);
      return;
    }
    UI.pick({t:'abort'});UI.lock();sync();
    $('bt-feed').textContent='Reconectando…';el('status').textContent='Reconectando…';
    retry=setTimeout(()=>{
      if(current!==socket)return;
      if(Date.now()>=until){onlineLeft('No se pudo recuperar la conexión.',true);return}
      connectOnline(alias,saved,until);
    },700);
  };
}
el('online-open').onclick=()=>{
  if(socket)return;
  const alias=el('name').value.trim(),token=sessionStorage.getItem(resumeKey);
  if(!alias&&!token){reject('Escribe un alias.');return}
  el('online-open').disabled=true;
  el('error').textContent='';
  el('status').textContent=token?'Reconectando…':'Conectando…';
  connectOnline(alias,token);
};
el('private').onclick=()=>send({type:'private'});
el('casual').onclick=()=>send({type:'queue'});
el('cancel-search').onclick=()=>send({type:'idle'});
el('ranked-start').onclick=async()=>{
  const prep=rankedPrep,current=socket;
  if(!prep||current?.readyState!==WebSocket.OPEN||rankedBusy||rankedWaiting)return;
  rankedBusy=true;el('error').textContent='';sync();
  try{
    const {rosterForBattle}=await loadCompetitive();
    if(prep!==rankedPrep||current!==socket)return;
    send({type:'ranked-queue',ladder:prep.ladder,team:rosterForBattle(prep.format,BT.team)});
  }catch(error){reject(error.message)}
};
el('ranked-back').onclick=()=>{btMenu();view('ranked')};
function prepareRanked(ladder,format,label){
  if(state?.match&&!state.match.state.over)return false;
  const alias=el('name').value;
  btMenu();view('battle');btMode('pvp');
  rankedPrep={ladder,format};
  el('panel').hidden=false;
  el('name').value=alias;
  el('transport').value='online';changeTransport();
  $('bt-format').value=format;
  el('ranked-rules').textContent=label;
  sync();el('ranked-heading').focus({preventScroll:true});
  return true;
}
async function enterTournament(id,series){
  const busy=()=>socket?.readyState===WebSocket.CONNECTING||
    state?.match&&!state.match.state.over&&(!state.tournament||socket);
  if(busy())return false;
  const renew=()=>trainerTournamentTicket(id,series);
  const admission=await renew();
  if(busy())return false;
  btMenu();view('battle');btMode('pvp');
  el('panel').hidden=false;el('connect').hidden=true;
  el('transport').value='online';changeTransport();
  connectOnline('',null,admission.expiresAt,{...admission,renew});
  return true;
}
function concedeTournament(){
  if(!state?.tournament||!state.match||state.match.state.over)return;
  send({type:'concede-series',match:state.match.id,revision:state.match.revision});
}
el('code-form').onsubmit=event=>{
  event.preventDefault();
  send({type:'code',code:el('code').value.trim()});
};

const social={
  get status(){return {connected:!!socialDirectory?.social,connecting:socket?.readyState===WebSocket.CONNECTING||
    socket?.readyState===WebSocket.OPEN&&!socialDirectory&&!state,busy:!!state||!!(socialDirectory?.code||socialDirectory?.queued||socialDirectory?.ranked),
    outgoing:socialDirectory?.outgoing,invites:socialDirectory?.invites.filter(invite=>invite.friend)??[]}},
  connect(alias){
    if(state||peer||session||!$('bt-game').hidden)return false;
    if(socket?.readyState===WebSocket.CONNECTING)return true;
    btMenu();btMode('pvp');
    el('panel').hidden=false;
    el('transport').value='online';changeTransport();
    el('name').value=alias;el('online-open').click();
    return true;
  },
  disconnect(){if(!state)reset()},
  invite(code){
    if(!this.status.connected||this.status.busy)return false;
    send({type:'friend-challenge',to:code});return true;
  },
  reply(from,accept){if(this.status.connected)send({type:'reply',from,accept})}
};
battlePvp={start:()=>start().catch(e=>reject(e.message)),sync,reset,prepareRanked,enterTournament,concedeTournament,social,rematch:()=>send({type:'lobby'})};
if(sessionStorage.getItem(resumeKey)){
  BT.mode='pvp';el('panel').hidden=false;el('transport').value='online';changeTransport();
  connectOnline('',sessionStorage.getItem(resumeKey));
}
sync();
