(()=>{
  const el=id=>document.getElementById('lan-'+id);
  const panel=el('panel'), content=el('content');
  let socket=null, state=null, selected=[1], rivalId='';
  el('ip').value=location.hostname==='localhost'?'127.0.0.1':location.hostname;
  const pagePort=location.port || (location.protocol==='http:'?'80':'3210');
  el('port').value=pagePort;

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
  function send(msg) {
    if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify(msg));
  }
  function connect(type) {
    const name=el('name').value.trim(), ip=el('ip').value.trim(), port=Number(el('port').value);
    const parts=ip.split('.');
    el('error').textContent='';
    if(!name) {el('error').textContent='Escribe tu nombre.';return}
    const local=parts.length===4 && parts.every(p=>/^\d{1,3}$/.test(p)&&String(+p)===p&&+p<=255) &&
      (+parts[0]===10 || +parts[0]===127 || ip.startsWith('192.168.') ||
       (+parts[0]===172 && +parts[1]>=16 && +parts[1]<=31) || ip.startsWith('169.254.'));
    if(!local || !Number.isInteger(port) || port<1 || port>65535) {
      el('error').textContent='Introduce una IPv4 local y un puerto entre 1 y 65535.';return;
    }
    const url=new URL('http://'+ip+':'+port);
    if(type==='create' && ip!=='127.0.0.1') {
      el('error').textContent='Abre la dirección 127.0.0.1 del servidor en el anfitrión para crear la partida.';return;
    }
    if(location.origin!==url.origin && !(location.hostname==='localhost' && ip==='127.0.0.1' && +pagePort===port)) {
      url.hash=new URLSearchParams({lan:type,name}).toString();
      location.assign(url.href);
      return;
    }
    if(socket) return;
    const client=new WebSocket('ws://'+location.host+'/lan');
    socket=client;
    el('status').textContent='Conectando…';
    client.onopen=()=>send({type,name});
    client.onmessage=({data})=>{
      const msg=JSON.parse(data);
      if(msg.type==='error') {
        el('error').textContent=msg.message;
        if(!state) client.close();
        return;
      }
      state=msg;
      el('error').textContent='';
      render();
    };
    client.onerror=()=>el('error').textContent='No se pudo conectar. Comprueba el servidor LAN, la IP y el puerto.';
    client.onclose=event=>{
      const last=state?.match;
      const winner=last?.state.over;
      const result=event.reason && winner && last.sides[winner]===state.id?' Victoria.':'';
      state=null;socket=null;selected=[1];rivalId='';
      panel.removeAttribute('data-connected');
      content.replaceChildren();el('room').hidden=true;el('connect').hidden=false;
      el('status').textContent=(event.reason || (event.code===1006?'Se perdió la conexión con el servidor.':'Sin conexión'))+result;
    };
  }
  function render() {
    const {id,host,players,match}=state, me=players.find(p=>p.id===id);
    panel.toggleAttribute('data-connected',true);
    el('connect').hidden=true;el('room').hidden=false;
    const endpoints=state.addresses.map(ip=>ip+':'+pagePort);
    el('status').textContent='Conectado · '+endpoints.join(' / ');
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
      const label=add('label','Rival'), select=add('select','',label);
      const rivals=players.filter(p=>p.id!==id && p.ready);
      for(const p of rivals) add('option',p.name,select).value=p.id;
      if(rivals.some(p=>p.id===rivalId)) select.value=rivalId;
      select.onchange=()=>rivalId=select.value;
      button('Iniciar partida',()=>send({type:'start',rival:select.value}),!me.ready || !rivals.length);
    }
  }
  function renderBattle(match) {
    const {sides,state:b,log}=match;
    const side=Object.keys(sides).find(s=>sides[s]===state.id);
    add('h3',b.over?(side?(b.over===side?'Victoria':'Derrota'):'Fin del combate'):'Turno '+(b.turn+1));
    for(const s of ['p','a']) {
      const mon=b[s].team[b[s].i], player=state.players.find(p=>p.id===sides[s]);
      const row=add('p',(player?.name || 'Desconectado')+' · '+mon.name+' · '+mon.hp+'/'+mon.maxHp+' PS '+(STL[mon.status]||''));
      const bar=add('progress','',row);bar.max=mon.maxHp;bar.value=mon.hp;bar.setAttribute('aria-label','PS de '+mon.name);
    }
    if(log.length) add('p',log.join(' '));
    if(b.over) {
      if(state.id===state.host) button('Volver al lobby',()=>send({type:'lobby'}));
      return;
    }
    if(!side || match.submitted) {add('p',side?'Esperando al rival…':'Espectador');return}
    const {team,i}=b[side], mon=team[i];
    const act=(kind,index)=>send({type:'action',kind,index,turn:b.turn,match:match.id});
    mon.mv.forEach((mv,j)=>button(mv.n+' · '+mv.pp+' PP',()=>act('move',j),!mv.pp));
    if(mon.mv.every(m=>!m.pp)) button('Forcejeo',()=>act('move',-1));
    team.forEach((m,j)=>{if(j!==i && !m.fainted) button('Cambiar a '+m.name,()=>act('switch',j))});
  }
  el('create').onclick=()=>connect('create');
  el('join').onclick=()=>connect('join');
  el('leave').onclick=()=>socket?.close(1000);
  const params=new URLSearchParams(location.hash.slice(1));
  if(['create','join'].includes(params.get('lan'))) {
    history.replaceState(null,'',location.pathname+location.search);
    view('battle');panel.open=true;el('name').value=(params.get('name')||'').slice(0,24);
    connect(params.get('lan'));
  }
})();
