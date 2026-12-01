const {randomUUID} = require('node:crypto');
const {createBattleEngine} = require('../battle.js');
const {roster,makeMon} = require('./teams.cjs');

function check(ok,message) {
  if (!ok) throw new Error(message);
}

class Session {
  players = new Map();
  host = null;
  match = null;

  snapshot(id) {
    const m=this.match;
    return {type:'state',id,host:this.host,roster,
      players:[...this.players.values()].map(({id,name,ready,team})=>({id,name,ready,team})),
      match:m && {id:m.id,sides:m.sides,state:m.state,log:m.log,submitted:Object.hasOwn(m.actions,id)}};
  }

  async receive(id,msg,local) {
    check(msg && typeof msg==='object' && !Array.isArray(msg),'Mensaje inválido.');
    const player=this.players.get(id);
    if (!player) {
      check(msg.type==='create' || msg.type==='join','Primero entra en una partida.');
      check(typeof msg.name==='string' && msg.name.trim().length>0 && msg.name.length<=24,'Escribe un nombre de hasta 24 caracteres.');
      if (msg.type==='create') {
        check(local,'Crea la partida desde el dispositivo anfitrión en 127.0.0.1.');
        check(!this.host,'Ya hay una partida creada.');
        this.host=id;
      } else {
        check(this.host,'El anfitrión aún no ha creado la partida.');
        check(!this.match,'El combate ya ha empezado.');
        check(this.players.size<8,'El lobby está lleno.');
      }
      this.players.set(id,{id,name:msg.name.trim(),ready:false,team:[]});
      return;
    }
    const m=this.match;
    switch (msg.type) {
      case 'ready':
        check(!m && typeof msg.ready==='boolean','Ahora no puedes cambiar tu equipo.');
        check(Array.isArray(msg.team) && msg.team.length>=1 && msg.team.length<=roster.length &&
          new Set(msg.team).size===msg.team.length && msg.team.every(i=>roster.some(r=>r.id===i)),'Selecciona un equipo válido.');
        Object.assign(player,{ready:msg.ready,team:msg.team});
        break;
      case 'start': {
        const rival=this.players.get(msg.rival);
        check(!m && id===this.host && player.ready && rival && rival!==player && rival.ready,'El anfitrión y su rival deben estar preparados.');
        const side=p=>({team:p.team.map(makeMon),i:0});
        const state={p:side(player),a:side(rival),turn:0,over:null};
        const log=[];
        const noop=()=>{};
        const events={say:t=>log.push(t),hud:noop,pop:noop,attack:noop,hit:noop,hp:noop,miss:noop,
          faint:noop,leave:noop,switchIn:noop,enter:noop};
        const engine=createBattleEngine(state,events,(_,options)=>options[0]);
        this.match={id:randomUUID(),sides:{p:id,a:rival.id},actions:{},state,engine,log};
        break;
      }
      case 'action': {
        check(m && !m.state.over && msg.match===m.id && msg.turn===m.state.turn,'El turno ya no está disponible.');
        const side=id===m.sides.p?'p':id===m.sides.a?'a':null;
        check(side && !m.actions[id],'Ya elegiste una acción o estás como espectador.');
        const mon=m.engine.act(side), i=msg.index;
        check(Number.isInteger(i),'Acción inválida.');
        const validMove=i===-1 ? mon.mv.every(v=>!v.pp) : mon.mv[i]?.pp>0;
        check((msg.kind==='move' && validMove) ||
          (msg.kind==='switch' && i!==m.state[side].i && m.engine.alive(side).includes(i)),'Acción inválida.');
        m.actions[id]={t:msg.kind,i};
        const {p,a}=m.sides;
        if (m.actions[p] && m.actions[a]) {
          m.log.length=0;
          await m.engine.turn(m.actions[p],m.actions[a]);
          m.actions={};
          if (!m.state.over && m.state.turn>=120) m.state.over=m.engine.hpPct('p')>=m.engine.hpPct('a')?'p':'a';
        }
        break;
      }
      case 'lobby':
        check(id===this.host && m?.state.over,'El combate sigue en curso.');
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
      m.log=['El rival se ha desconectado.'];
    }
    if (this.host===id) {
      this.host=null;
    }
  }
}

module.exports={Session};
