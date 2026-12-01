// Keep this version in sync with the entry URL in index.html.
import {Session} from './session.mjs?v=2';
import {LanPeer} from './peer.mjs?v=2';
import {prepareTeam} from './teams.mjs?v=2';

const el=id=>document.getElementById('lan-'+id);
const content=el('content');
const go=$('bt-go');
let peer=null, role=null, session=null, state=null, queue=Promise.resolve(), painting=Promise.resolve();
let ownId, guestId, name, shownMatch, chosenTurn, pending=null;

function sync() {
  const pvp=BT.mode==='pvp';
  const me=state?.players.find(p=>p.id===state.id);
  const waiting=pending!==null;
  $('bt-team').inert=pvp && (waiting || !!me?.ready);
  go.hidden=pvp && !el('panel').hidden && (!state || !!state.match);
  if(pvp) {
    go.disabled=waiting;
    go.textContent=waiting?'Validando equipo…':me?.ready?'Editar equipo':me?'Marcar equipo como preparado':'⚔️ Crear o aceptar desafío';
  }
}
function reset(status='Sin conexión') {
  peer?.close();
  peer=null;role=null;session=null;state=null;queue=Promise.resolve();
  shownMatch=null;chosenTurn=null;pending=null;
  el('panel').hidden=true;
  el('connect').hidden=false;
  for(const id of ['signal','room','leave','outbox','inbox','copy','apply']) el(id).hidden=true;
  el('out').value=el('in').value='';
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
  pending=null;
  el('error').textContent=message;
  sync();
  if(state?.match && !state.match.state.over) {
    $('bt-feed').textContent=message;
    chosenTurn=null;
    if(!UI._res && !state.match.submitted) choose(state.match);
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
  if(session) command(ownId,msg);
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
      if(session) {command(guestId,msg);return}
      if(msg?.type==='error' && typeof msg.message==='string') {reject(msg.message);return}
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
  session=new Session(createBattleEngine,buildTeam);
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
window.addEventListener('pagehide',()=>reset());


function add(tag,text,parent=content) {
  const node=document.createElement(tag);
  node.textContent=text;
  parent.append(node);
  return node;
}
function button(label,action,disabled=false) {
  const b=add('button',label);
  b.className='btn alt';
  b.disabled=disabled;
  b.onclick=action;
}
function start() {
  if(!state) {
    el('panel').hidden=false;
    sync();
    el('name').focus();
    return;
  }
  const ready=!state.players.find(p=>p.id===state.id).ready;
  const team=BT.team.filter(s=>s?.mv.length).map(s=>({id:s.id,moves:s.mv.map(m=>m.slug),item:s.item}));
  if(ready && !team.length) {
    $('bt-err').textContent='Añade al menos un Pokémon con un movimiento.';
    return;
  }
  $('bt-err').textContent='';
  pending=ready;sync();
  send({type:'ready',ready,team});
}

function render() {
  const current=state;
  const me=current.players.find(p=>p.id===current.id);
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
  el('room').hidden=false;
  el('status').textContent='Conectado · '+(id===host?'Anfitrión':'Invitado');
  content.replaceChildren();
  add('h3','Lobby');
  const list=add('ul','');
  for(const p of players) add('li',p.name+(p.id===host?' · Anfitrión':'')+(p.ready?' · Preparado':' · Eligiendo equipo'),list);
  if(id===host) {
    const rival=players.find(p=>p.id!==id);
    button('Iniciar partida',()=>send({type:'start',rival:rival.id}),!me.ready || !rival?.ready);
  }
}

function choose(match) {
  UI.choose().then(({t,i,mega})=>{
    chosenTurn=match.state.turn;
    send({type:'action',kind:t,index:i,mega,turn:chosenTurn,match:match.id});
  });
}
async function replay(list,relative,next) {
  for(const [type,who,arg,data] of list) {
    if(type==='say') {await UI.say(who);continue}
    const s=relative(who), mon=BE.act(s);
    switch(type) {
      case 'switchIn':
        B[s].i=arg;UI.switchIn(s,BE.act(s));break;
      case 'megaAnim': {
        const evolved=next[who].team[B[s].i];
        Object.assign(mon,{name:evolved.name,types:evolved.types,megaOn:true,maxHp:evolved.maxHp,hp:arg});
        UI.shown[s]=arg;
        await UI.megaAnim(s,mon);
        break;
      }
      case 'hit':
        mon.hp=arg;await UI.hit(s,data);break;
      case 'hp':
        mon.hp=arg;await UI.hp(s);break;
      case 'hud':
        mon.status=arg;UI.hud(s);break;
      case 'faint':
        mon.hp=0;mon.fainted=true;await UI.faint(s);break;
      case 'attack': {
        const move=arg==='struggle'?STRUGGLE:mon.mv.find(m=>m.slug===arg);
        if(move) await UI.attack(s,move);
        break;
      }
      case 'pop':
        await UI.pop(s,arg,data);break;
      case 'miss':
      case 'leave':
      case 'enter':
        await UI[type](s);break;
    }
  }
}

async function showMatch({id,players,match}) {
  const next=match.state, own=match.sides.p===id?'p':'a';
  const relative=s=>s===own?'p':'a';
  const first=shownMatch!==match.id;
  if(!first && B.over) {
    if(!peer) $('bt-res').querySelector('[onclick="btAgain()"]')?.remove();
    return;
  }
  if(first || next.turn!==B.turn || next.over) {
    UI._res=null;UI.megaSel=false;UI.lock();
  }
  if(first) {
    shownMatch=match.id;chosenTurn=null;
    B.trainer=null;
    UI.open();
    for(const s of ['p','a']) {
      const label=players.find(p=>p.id===match.sides[s])?.name;
      if(label) UI.hudEl(relative(s)).querySelector('.hud-side').textContent=label;
    }
  } else if(next.turn!==B.turn) {
    await replay(match.events,relative,next);
  }
  B.p=structuredClone(next[own]);B.a=structuredClone(next[own==='p'?'a':'p']);
  B.turn=next.turn;B.over=next.over?relative(next.over):null;
  for(const s of ['p','a']) {
    const mon=BE.act(s);
    if(first) UI.switchIn(s,mon);
    UI.shown[s]=mon.hp;UI.hud(s);
    if(first) await UI.enter(s);
    UI.wr(s).style.opacity=mon.fainted?0:1;
  }
  if(B.over) {
    if(match.notice) await UI.say(match.notice);
    await UI.result(B.over,{message:match.notice|| (B.over==='p'?'Has ganado el desafío.':'Tu rival ha ganado el desafío.'),againLabel:peer?'Volver al lobby':null});
  } else if(match.submitted || chosenTurn===B.turn) {
    $('bt-feed').textContent='Esperando al rival…';
  } else if(!UI._res) {
    UI.turnHeader(B.turn+1);choose(match);
  }
}

const slug=value=>typeof value==='string' && /^[a-z0-9-]{1,60}$/.test(value);
const hp=value=>Number.isInteger(value) && value>=0 && value<=10000;
function validSide(side) {
  const types=value=>Array.isArray(value) && value.length>0 && value.length<=2 && value.every(t=>Object.hasOwn(TYPES,t));
  return Array.isArray(side?.team) && side.team.length>0 && side.team.length<=6 && Number.isInteger(side.i) && !!side.team[side.i] &&
    side.team.every(m=>m && Number.isInteger(m.id) && all[m.id-1]?.id===m.id &&
      typeof m.name==='string' && Number.isInteger(m.lv) && hp(m.hp) && hp(m.maxHp) && m.maxHp>0 && m.hp<=m.maxHp && types(m.types) &&
      (m.status==null || Object.hasOwn(STL,m.status)) && m.stg &&
      (!m.mega || (slug(m.mega.key) && slug(m.mega.form) && Number.isInteger(m.mega.id) && typeof m.mega.label==='string')) &&
      Array.isArray(m.mv) && m.mv.length>0 && m.mv.length<=4 &&
      m.mv.every(v=>v && slug(v.slug) && Object.hasOwn(TYPES,v.t) && Object.hasOwn(CAT,v.c) && hp(v.p) && hp(v.pp) && hp(v.max) &&
        (v.a==null || hp(v.a)) && typeof v.n==='string'));
}
function validEvent(e) {
  if(!Array.isArray(e)) return false;
  const [type,s,arg,data]=e;
  if(type==='say') return typeof s==='string';
  if(s!=='p' && s!=='a') return false;
  switch(type) {
    case 'switchIn': return Number.isInteger(arg) && arg>=0 && arg<6;
    case 'hit': return hp(arg) && Number.isFinite(data?.eff) && hp(data?.dmg);
    case 'hp':
    case 'megaAnim': return hp(arg);
    case 'hud': return arg==null || Object.hasOwn(STL,arg);
    case 'attack': return slug(arg);
    case 'pop': return typeof arg==='string' && typeof data==='string';
    default: return ['miss','faint','leave','enter'].includes(type);
  }
}
function validState(msg) {
  if(msg?.type!=='state' || !Array.isArray(msg.players) || msg.players.length!==2 ||
     msg.id===msg.host || ![msg.id,msg.host].every(id=>typeof id==='string' &&
       msg.players.some(p=>p?.id===id && typeof p.name==='string' && p.name.length<=24 && typeof p.ready==='boolean'))) return false;
  const m=msg.match;
  return !m || (typeof m.id==='string' && m.sides?.p===msg.host && m.sides?.a===msg.id &&
    typeof m.notice==='string' && typeof m.submitted==='boolean' && hp(m.state?.turn) &&
    [null,'p','a'].includes(m.state.over) && validSide(m.state.p) && validSide(m.state.a) &&
    Array.isArray(m.events) && m.events.every(validEvent));
}

battlePvp={start,sync,reset,rematch:()=>send({type:'lobby'})};
sync();
