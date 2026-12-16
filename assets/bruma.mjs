import {
  fauna, starters, start, recover, step, nearby, tile, objective, rest, heal, encounter, duel, canCapture
} from './bruma-world.mjs';
import {portrait,drawMap} from './bruma-art.mjs';

const key='neggydex_bruma_v1';
const directions={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',w:'up',a:'left',s:'down',d:'right'};
const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
function button(label,action,disabled=false){
  const el=node('button',label);
  el.type='button';
  el.disabled=disabled;
  el.onclick=action;
  return el;
}
function health(mon){
  const line=node('div',null,'br-life');
  const bar=node('progress');
  bar.max=40;bar.value=mon.hp;bar.ariaLabel='Salud de '+fauna[mon.key].name;
  line.append(node('b',fauna[mon.key].name),node('span',mon.hp+' / 40 PS'),bar);
  return line;
}

let mounted=false;
export function openBruma(root,engine){
  if(mounted)return;
  mounted=true;
  const get=id=>root.querySelector('#br-'+id);
  const scene=get('scene'),choices=get('choices'),message=get('message'),map=get('map'),pad=get('pad');
  let game,fight,terrainSteps=0,mode='start',busy=false;
  const say=text=>message.textContent=text;
  function save(){
    try{
      localStorage.setItem(key,JSON.stringify(game));
      get('save').textContent='Guardado en este navegador';
    }catch{
      get('save').textContent='No se pudo guardar. Conserva esta pestaña abierta.';
    }
  }
  function showMode(value){
    mode=value;
    pad.hidden=value!=='walk';
    map.hidden=value==='duel';
    get('fight').hidden=value!=='duel';
    choices.replaceChildren();
    scene.dataset.mode=value;
  }
  function showParty(){
    const roster=get('team');
    roster.replaceChildren();
    for(const [i,mon] of (fight?.state.p.team||game.team).entries()){
      const row=node('li');
      const use=button('Curar',()=>{
        if(mode==='walk'&&heal(game,i))walk(fauna[mon.key].name+' ha recuperado salud.');
      },mode!=='walk'||mon.hp>=40||game.herbs===0);
      use.ariaLabel='Curar a '+fauna[mon.key].name;
      row.append(portrait(mon.key),health(mon),use);
      roster.append(row);
    }
    get('items').textContent=game.herbs+' hierbas  /  '+game.seals+' sellos';
    get('goal').textContent=objective(game);
    const trail=node('ol',null,'br-trail');
    for(const [name,done] of [['Captura',game.team.length>1],['Teo',game.teo],['Sol',game.sol],['Faro',game.lit]]){
      const step=node('li',name,done?'done':'');
      step.ariaLabel=name+(done?', completado':', pendiente');
      trail.append(step);
    }
    get('goal').append(trail);
    get('quest').textContent=game.lit?'Faro encendido':'La luz del faro';
    get('zone').textContent=game.x<12?'Puerto Bruma':game.x<14?'Puente del Alba':game.x<24?'Ruta del Este':'Cabo del Faro';
    get('reset').disabled=mode!=='walk';
  }
  function walk(text){
    showMode('walk');
    const npc=nearby(game),grass=tile(game.x,game.y)==='grass';
    drawMap(map,game);
    map.ariaLabel=getLocation()+(npc?' Cerca de '+npc.name+'.':'');
    get('talk').textContent=npc?(npc.id==='beacon'?'Faro':npc.name):grass?'Rastrear':'Examinar';
    say(text||(npc?'Estás junto a '+npc.name+'. Pulsa la acción para interactuar.':
      grass?'Se mueve la hierba. Rastrea las huellas o sigue caminando.':objective(game)));
    showParty();
    save();
  }
  function getLocation(){
    return 'Columna '+game.x+', fila '+game.y+'.';
  }
  function move(direction){
    if(mode!=='walk')return;
    if(!step(game,direction)){
      const npc=nearby(game);
      say(npc?'Pulsa la acción para interactuar con '+npc.name+'.':'Paso bloqueado. Busca el sendero de arena.');
      return;
    }
    const grass=tile(game.x,game.y)==='grass';
    terrainSteps=grass?terrainSteps+1:0;
    if(grass&&(terrainSteps>=4||Math.random()<0.22)){
      terrainSteps=0;
      save();
      beginDuel();
    }else walk();
  }
  function dialog(text,label,action){
    showMode('talk');
    showParty();
    say(text);
    choices.append(button(label,action),button('Volver',()=>walk()));
    choices.firstChild.focus({preventScroll:true});
  }
  function interact(){
    if(mode!=='walk')return;
    const npc=nearby(game);
    if(!npc){
      if(tile(game.x,game.y)==='grass')return beginDuel();
      say(getLocation()+' '+(game.x<11?'Nora te espera al norte del camino, junto a las casas.':
        game.x<24?'Busca huellas en la hierba que bordea el sendero.':'El faro está al norte de Sol.'));
      return;
    }
    if(npc.id==='nora'){
      dialog('Nora — El faro se ha apagado. Teo y Sol guardan el camino. Descansa aquí y te daré sellos para capturar criaturas.','Descansar',()=>{
        rest(game);walk('Tu equipo está recuperado y tienes tres sellos.');
      });
    }else if(npc.id==='beacon'){
      if(!game.sol||game.lit)return say(game.lit?'La luz alcanza el puerto.':'Sol custodia la llave del faro.');
      dialog('La lente está a oscuras. Tienes la llave de Sol.','Encender el faro',()=>{
        game.lit=true;walk('¡Misión cumplida! La luz vuelve a guiar a los barcos de Bruma.');
      });
    }else if(game[npc.id]){
      say(npc.name+' — '+objective(game));
    }else if(npc.id==='teo'&&game.team.length<2){
      say('Teo — Trae un segundo compañero. En la hierba, baja sus PS a 20 o menos y usa un sello.');
    }else if(npc.id==='sol'&&!game.teo){
      say('Sol — Antes de subir al faro, supera la prueba de Teo al otro lado del bosque.');
    }else{
      dialog(npc.name+' — Si vences a '+fauna[npc.rival].name+', '+(npc.id==='sol'?'te entregaré la llave.':'te enseñaré el camino al faro.'),'Aceptar duelo',()=>beginDuel(npc));
    }
  }
  function beginDuel(trainer){
    fight=duel(game,trainer?.rival||encounter(game),trainer,engine);
    showMode('duel');
    drawDuel(trainer?'Duelo contra '+trainer.name+'.':'¡Una criatura salvaje! Usa un sello cuando tenga 20 PS o menos.');
    get('save').textContent='El duelo se guarda al terminar. Si recargas, volverás al último paso.';
  }
  function finish(){
    const result=fight.finish();
    fight=null;
    walk(result);
    get('talk').focus({preventScroll:true});
  }
  async function act(t,i){
    if(!fight||busy)return;
    busy=true;
    try{
      if(!await fight.act(t,i)){say('No puedes realizar esa acción.');return}
      if(fight.state.over)return finish();
      const last=fight.events.filter(e=>e[0]==='say').map(e=>e[1]).slice(-2).join(' ');
      drawDuel(last);
    }catch{
      fight=null;
      walk('El duelo se interrumpió. Conservas tu equipo anterior.');
    }finally{busy=false}
  }
  function drawDuel(text){
    showParty();
    const {state,foe,trainer}=fight;
    const active=state.p.team[state.p.i];
    const arena=get('fight');
    arena.replaceChildren();
    for(const m of [foe,active]){
      const line=node('div');
      line.append(health(m),portrait(m.key));
      arena.append(line);
    }
    const previous=choices.contains(document.activeElement)?document.activeElement.textContent:'';
    choices.replaceChildren();
    if(active.hp){
      active.mv.forEach((move,i)=>{
        const attack=button(move.n+' ('+move.pp+' PP)',()=>act('move',i),move.pp<=0);
        attack.title=fauna[active.key].name+' / '+(i?fauna[active.key].element:'Normal');
        choices.append(attack);
      });
      if(!active.mv.some(m=>m.pp))choices.append(button('Forcejeo',()=>act('move',-1)));
      if(!trainer){
        const ready=canCapture(game,foe.key,foe.hp,foe.maxHp);
        choices.append(button('Usar sello',()=>{if(!busy&&fight.capture())finish()},!ready));
        if(ready)text='¡Puedes capturar a '+foe.name+' con un sello!';
        else if(game.team.some(m=>m.key===foe.key))text='Ya tienes a '+foe.name+' en tu equipo.';
        else if(!game.seals)text='Nora tiene más sellos en el puerto.';
      }
    }else text='Elige un relevo para continuar.';
    for(const [i,m] of state.p.team.entries()){
      if(i!==state.p.i&&m.hp)choices.append(button('Relevo · '+m.name,()=>act('switch',i)));
    }
    choices.append(button('Retirarse',()=>{if(!busy)finish()}));
    say(text||'Elige tu próxima acción.');
    const next=[...choices.children].find(el=>!el.disabled&&el.textContent.split(' (')[0]===previous.split(' (')[0]);
    (next||choices.querySelector('button:enabled')).focus({preventScroll:true});
  }
  function choose(){
    showMode('start');
    game=null;
    drawMap(map,{x:4,y:7,team:[],lit:false});
    const guide=node('li','Elige a Junco, Lumbre o Nácar. Hay tres criaturas más en la hierba de la ruta.');
    get('team').replaceChildren(guide);get('items').textContent='Dos hierbas y tres sellos al partir';
    get('quest').textContent='La luz del faro';
    get('goal').textContent='El faro se ha apagado. Cruza el bosque y ayuda al puerto a recuperar su luz.';
    get('zone').textContent='Puerto Bruma';
    get('reset').disabled=true;
    say('Elige a tu primer compañero.');
    for(const id of starters){
      const select=button('',()=>{game=start(id);walk('Camina al este con las flechas. Nora está junto a las casas.')});
      select.append(portrait(id),node('b',fauna[id].name),node('span',fauna[id].element));
      choices.append(select);
    }
  }
  for(const key of pad.querySelectorAll('[data-step]'))key.onclick=()=>move(key.dataset.step);
  get('talk').onclick=interact;
  get('reset').onclick=()=>{
    if(mode==='walk')dialog('Se borrará la partida de Bruma en este navegador. ¿Empezar de nuevo?','Borrar partida',()=>{
      try{localStorage.removeItem(key)}catch{say('No se pudo borrar la partida.');return}
      get('save').textContent='';choose();
    });
  };
  window.addEventListener('keydown',e=>{
    if(!root.classList.contains('on')||mode!=='walk'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||
       !document.getElementById('cmd').hidden||!document.getElementById('setp').hidden||
       document.querySelector('main').inert||e.target.matches('input,textarea,select'))return;
    const direction=directions[e.key];
    if(direction){e.preventDefault();move(direction)}
    if(e.key.toLowerCase()==='e'&&!e.repeat){e.preventDefault();interact()}
  });
  new ResizeObserver(()=>{
    if(map.clientWidth&&mode!=='duel')drawMap(map,game||{x:4,y:7,team:[],lit:false});
  }).observe(map);
  let raw;
  try{raw=localStorage.getItem(key)}catch{get('save').textContent='Almacenamiento no disponible.'}
  if(!raw){choose();return}
  try{game=recover(raw)}catch{
    showMode('start');
    say('La partida guardada no se puede leer. Para reemplazarla, elige empezar otra.');
    choices.append(button('Empezar otra partida',choose));
    return;
  }
  walk('Partida recuperada. '+objective(game));
}
