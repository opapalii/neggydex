import {Session} from './session.mjs';
import {LanPeer} from './peer.mjs';

const el=id=>document.getElementById('lan-'+id);
const content=el('content');
const arenaTemplate=document.getElementById('ar').cloneNode(true);
arenaTemplate.removeAttribute('id');
arenaTemplate.classList.add('lan-arena');
for(const node of arenaTemplate.querySelectorAll('[id]')) node.removeAttribute('id');
let peer=null, role=null, session=null, state=null, selected=[1], queue=Promise.resolve();
let ownId, guestId, name;

function reset(status='Sin conexión') {
  peer?.close();
  peer=null;role=null;session=null;state=null;selected=[1];queue=Promise.resolve();
  el('connect').hidden=false;
  for(const id of ['signal','room','leave','outbox','inbox','copy','apply']) el(id).hidden=true;
  el('out').value=el('in').value='';
  content.replaceChildren();
  el('status').textContent=status;el('error').textContent='';
}
function lost(reason) {
  const match=state?.match;
  if(match?.state.over || (session && match)) {
    if(session) {session.leave(guestId);state=session.snapshot(ownId)}
    peer?.close();peer=null;
    render();
    el('status').textContent=reason;
  } else reset(reason);
}
function command(id,msg) {
  const current=peer;
  queue=queue.then(async()=>{
    if(!current || current!==peer) return;
    try {
      await session.receive(id,msg,id===ownId);
    } catch(e) {
      if(id===guestId) current.send({type:'error',message:e.message});
      else el('error').textContent=e.message;
      return;
    }
    if(current!==peer) return;
    if(session.players.has(guestId)) {
      current.send(session.snapshot(guestId));
      state=session.snapshot(ownId);el('error').textContent='';render();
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
      if(role==='guest') current.send({type:'join',name});
      el('status').textContent='Canal abierto. Entrando al lobby…';
    },
    message:msg=>{
      if(session) {command(guestId,msg);return}
      if(msg?.type==='error') {el('error').textContent=msg.message;return}
      if(msg?.type!=='state' || !Array.isArray(msg.players) || msg.players.length!==2 ||
        !msg.players.some(p=>p.id===msg.id) || msg.id===msg.host) throw Error();
      state=msg;el('error').textContent='';render();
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
  if(!name) {el('error').textContent='Escribe tu nombre.';return}
  if(!window.isSecureContext || !window.RTCPeerConnection) {
    el('error').textContent='Abre Neggydex en HTTPS con un navegador compatible con WebRTC.';return;
  }
  role=as;el('connect').hidden=true;el('signal').hidden=el('leave').hidden=false;
  if(as==='guest') {
    el('status').textContent='Esperando la oferta del anfitrión.';
    input('Código de oferta','Generar respuesta');return;
  }
  ownId=crypto.randomUUID();guestId=crypto.randomUUID();
  session=new Session(createBattleEngine);
  let current;
  try {current=createPeer()} catch {reset('Este navegador no pudo abrir una conexión WebRTC.');return}
  command(ownId,{type:'create',name});
  el('status').textContent='Preparando la oferta…';
  current.offer().then(code=>{
    if(current!==peer) return;
    output('Oferta para tu rival',code);input('Código de respuesta','Conectar');
    el('status').textContent='Comparte la oferta y pega aquí la respuesta del rival.';
  }).catch(e=>{if(current===peer) reset(e.message)});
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
el('leave').onclick=()=>{reset();el('error').textContent=''};
window.addEventListener('pagehide',()=>reset());
if(location.hash==='#/lan') view('lan');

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
function render() {
  const {id,host,players,match}=state, me=players.find(p=>p.id===id);
  el('signal').hidden=true;
  el('connect').hidden=true;el('room').hidden=false;
  el('status').textContent='Conectado · '+(id===host?'Anfitrión':'Invitado');
  content.replaceChildren();
  if(match) {renderBattle(match);return}
  add('h3','Lobby');
  const list=add('ul','');
  for(const p of players) add('li',p.name+(p.id===host?' · Anfitrión':'')+(p.ready?' · Preparado':' · Eligiendo equipo'),list);
  const field=add('fieldset','');
  add('legend','Tu equipo · el primero seleccionado abre el combate',field);
  for(const mon of state.roster) {
    const label=add('label','',field), input=add('input','',label);
    label.append(mon.name);input.type='checkbox';input.checked=selected.includes(mon.id);input.disabled=me.ready;
    input.onchange=()=>{
      selected=selected.filter(id=>id!==mon.id);
      if(input.checked) selected.push(mon.id);
      render();
    };
  }
  button(me.ready?'Cambiar equipo':'Preparado',()=>send({type:'ready',ready:!me.ready,team:selected}),!selected.length);
  if(id===host) {
    const rival=players.find(p=>p.id!==id);
    button('Iniciar partida',()=>send({type:'start',rival:rival.id}),!me.ready || !rival?.ready);
  }
}
function renderBattle(match) {
  const {sides,state:b,log}=match;
  const side=Object.keys(sides).find(s=>sides[s]===state.id);
  add('h3',b.over?(side?(b.over===side?'Victoria':'Derrota'):'Fin del combate'):'Turno '+(b.turn+1));
  const arena=arenaTemplate.cloneNode(true);
  content.append(arena);
  arena.querySelector('.turnb').textContent='Turno '+(b.turn+(b.over?0:1));
  for(const s of ['p','a']) {
    const mon=b[s].team[b[s].i], player=state.players.find(p=>p.id===sides[s]);
    const own=s===side, hud=arena.querySelector(own?'.hme':'.hen');
    hud.querySelector('.hud-side').textContent=player?.name || 'Desconectado';
    hud.querySelector('.nm').textContent=mon.name;
    hud.querySelector('.lv').textContent='Nv. '+mon.lv;
    hud.querySelector('.stx').textContent=STL[mon.status] || '';
    hud.querySelector('.ht').textContent=mon.hp+'/'+mon.maxHp+' PS';
    hud.querySelector('.hpb i').style.width=100*mon.hp/mon.maxHp+'%';
    const img=arena.querySelector(own?'.bsp.p img':'.bsp.e img');
    img.src=SPR+(own?'back/':'')+Number(mon.id)+'.png';
    img.alt=mon.name;
  }
  if(log.length) add('p',log.join(' '));
  if(b.over) {
    if(peer && state.id===state.host) button('Volver al lobby',()=>send({type:'lobby'}));
    return;
  }
  if(match.submitted) {add('p','Esperando al rival…');return}
  const {team,i}=b[side], mon=team[i];
  const act=(kind,index)=>send({type:'action',kind,index,turn:b.turn,match:match.id});
  mon.mv.forEach((mv,j)=>button(mv.n+' · '+mv.pp+' PP',()=>act('move',j),!mv.pp));
  if(mon.mv.every(m=>!m.pp)) button('Forcejeo',()=>act('move',-1));
  team.forEach((m,j)=>{if(j!==i && !m.fainted) button('Cambiar a '+m.name,()=>act('switch',j))});
}
