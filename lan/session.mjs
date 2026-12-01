function check(ok,message) {
  if (!ok) throw new Error(message);
}

export class Session {
  constructor(engine,prepareTeam) { this.createEngine=engine;this.prepareTeam=prepareTeam }
  players = new Map();
  host = null;
  match = null;

  snapshot(id) {
    const m=this.match;
    return {type:'state',id,host:this.host,
      players:[...this.players.values()].map(({id,name,ready})=>({id,name,ready})),
      match:m && {id:m.id,sides:m.sides,state:m.state,events:m.events,notice:m.notice,submitted:Object.hasOwn(m.actions,id)}};
  }

  async receive(id,msg,local) {
    check(msg && typeof msg==='object' && !Array.isArray(msg),'Mensaje inválido.');
    const player=this.players.get(id);
    if (!player) {
      check(msg.type==='create' || msg.type==='join','Primero entra en una partida.');
      check(typeof msg.name==='string' && msg.name.trim().length>0 && msg.name.length<=24,'Escribe un nombre de hasta 24 caracteres.');
      if (msg.type==='create') {
        check(local,'Crea la partida desde el navegador anfitrión.');
        check(!this.host,'Ya hay una partida creada.');
        this.host=id;
      } else {
        check(this.host,'El anfitrión aún no ha creado la partida.');
        check(!this.match,'El combate ya ha empezado.');
        check(this.players.size<2,'El lobby está lleno.');
      }
      this.players.set(id,{id,name:msg.name.trim(),ready:false,team:[]});
      return;
    }
    const m=this.match;
    switch (msg.type) {
      case 'ready':
        check(!m && typeof msg.ready==='boolean','Ahora no puedes cambiar tu equipo.');
        player.team=msg.ready?await this.prepareTeam(msg.team):[];
        player.ready=msg.ready;
        break;
      case 'start': {
        const rival=this.players.get(msg.rival);
        check(!m && id===this.host && player.ready && rival && rival!==player && rival.ready,'El anfitrión y su rival deben estar preparados.');
        const side=p=>({team:structuredClone(p.team),i:0,megaUsed:false});
        const state={p:side(player),a:side(rival),turn:0,over:null,labels:{p:player.name,a:rival.name}};
        const events=[];
        const record=type=>(...args)=>{events.push([type,...args])};
        const active=s=>state[s].team[state[s].i];
        const engine=this.createEngine(state,{
          say:record('say'),hud:s=>record('hud')(s,active(s).status),pop:record('pop'),
          attack:(s,mv)=>record('attack')(s,mv.slug),miss:record('miss'),hit:(s,hit)=>record('hit')(s,active(s).hp,hit),
          hp:s=>record('hp')(s,active(s).hp),faint:record('faint'),leave:record('leave'),enter:record('enter'),
          switchIn:s=>record('switchIn')(s,state[s].i),megaAnim:s=>record('megaAnim')(s,active(s).hp),shown:{}
        },(_,options)=>options[0]);
        this.match={id:crypto.randomUUID(),sides:{p:id,a:rival.id},actions:{},state,engine,events,notice:''};
        break;
      }
      case 'action': {
        check(m && !m.state.over && msg.match===m.id && msg.turn===m.state.turn,'El turno ya no está disponible.');
        const side=id===m.sides.p?'p':id===m.sides.a?'a':null;
        check(side && !m.actions[id],'Ya elegiste una acción o estás como espectador.');
        const mon=m.engine.act(side), i=msg.index;
        if(msg.kind==='resign') {
          m.state.over=m.engine.other(side);
          m.notice='Un jugador se ha rendido.';
          break;
        }
        check(Number.isInteger(i),'Acción inválida.');
        const validMove=i===-1 ? !mon.mv.some((_,j)=>m.engine.canSelect(mon,j)) : m.engine.canSelect(mon,i);
        check((msg.kind==='move' && validMove) ||
          (msg.kind==='switch' && i!==m.state[side].i && m.engine.alive(side).includes(i)),'Acción inválida.');
        check(msg.mega!==true || (msg.kind==='move' && mon.mega && !mon.megaOn && !m.state[side].megaUsed),'Megaevolución no disponible.');
        m.actions[id]={t:msg.kind,i,mega:msg.mega===true};
        const {p,a}=m.sides;
        if (m.actions[p] && m.actions[a]) {
          m.events.length=0;
          await m.engine.turn(m.actions[p],m.actions[a]);
          m.actions={};
          if (!m.state.over && m.state.turn>=120) m.state.over=m.engine.hpPct('p')>=m.engine.hpPct('a')?'p':'a';
        }
        break;
      }
      case 'lobby':
        check(!m || m.state.over,'El combate sigue en curso.');
        this.match=null;
        for (const p of this.players.values()) p.ready=false;
        break;
      default: throw new Error('Mensaje desconocido.');
    }
  }

  leave(id) {
    if (!this.players.delete(id)) return;
    const m=this.match;
    if (m && !m.state.over && (id===m.sides.p || id===m.sides.a)) {
      m.state.over=id===m.sides.p?'a':'p';
      m.notice='El rival se ha desconectado.';
    }
    if (this.host===id) {
      this.host=null;
    }
  }
}
