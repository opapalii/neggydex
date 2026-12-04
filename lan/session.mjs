function check(ok,message) {
  if (!ok) throw new Error(message);
}

const percent=(hp,max)=>Math.ceil(hp/max*100);
const publicMon=m=>({
  id:m.id,name:m.name,lv:m.lv,types:m.types,hp:percent(m.hp,m.maxHp),maxHp:100,
  status:m.status??null,stg:m.stg,fainted:!!m.fainted,megaOn:!!m.megaOn,
  ...(m.megaOn?{mega:{id:m.mega.id,key:m.mega.key,form:m.mega.form,label:m.mega.label}}:{}),
  shownAbility:m.shownAbility, mv:[]
});

export class Session {
  constructor(engine,prepareTeam,record,rng){ this.createEngine=engine;this.prepareTeam=prepareTeam;this.record=record;this.rng=rng }
  players = new Map();
  host = null;
  match = null;

  chat(id,msg,now=Date.now()){
    const player=this.players.get(id),m=this.match;
    check(player && m && !m.state.over && msg.match===m.id && Object.values(m.sides).includes(id),'Chat fuera de combate.');
    check(typeof msg.text==='string' && msg.text.trim().length>0 && msg.text.length<=240 && !/[\u0000-\u001f\u007f]/u.test(msg.text),'Mensaje inválido.');
    check(now-(player.lastChat??-Infinity)>=850,'Espera antes de enviar otro mensaje.');
    player.lastChat=now;
    return {type:'chat',match:m.id,from:id,text:msg.text.trim()};
  }

  snapshot(id) {
    const m=this.match;
    const base={type:'state',id,host:this.host,
      players:[...this.players.values()].map(({id,name,ready})=>({id,name,ready})),match:null};
    if(!m)return base;
    const own=m.sides.p===id?'p':m.sides.a===id?'a':null;
    check(own,'No participas en el combate.');
    if(m.competition){
      base.match={id:m.id,sides:m.sides,notice:m.notice,...m.competition.snapshot(own)};
      return base;
    }
    const rival=m.engine.other(own);
    const hidden=m.state[rival];
    const visible={i:hidden.i,j:hidden.j,team:hidden.team.map((mon,i)=>m.revealed[rival].has(i)?publicMon(mon):{hidden:true})};
    const events=m.events.map(event=>{
      const [type,slot,arg,data]=event;
      if(slot?.[0]!==rival)return event;
      if(type==='switchIn')return [type,slot,arg,publicMon(data)];
      if(type==='megaAnim')return [type,slot,publicMon(arg)];
      if(type==='hp')return [type,slot,percent(arg,data),100];
      if(type==='hit')return [type,slot,percent(arg,data.maxHp),{eff:data.eff,crit:data.crit}];
      return event;
    });
    const {turn,over,format,field}=m.state;
    const replacement=['p','a'].some(s=>m.engine.required(s).length);
    base.match={id:m.id,sides:m.sides,state:{turn,over,format,field,[own]:m.state[own],[rival]:visible},
      revision:m.revision,events,notice:m.notice,submitted:Object.hasOwn(m.actions,id),
      replacement,required:m.engine.required(own)};
    return base;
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
        if(msg.ready&&msg.competitive!=null){
          const {simulator,validateRoster}=await import('../online/competitive.mjs?v=14');
          validateRoster(await simulator(),msg.team,msg.competitive);
          player.team=structuredClone(msg.team);
          player.competitive=msg.competitive;
        }else{
          player.team=msg.ready?await this.prepareTeam(msg.team):[];
          player.competitive=null;
        }
        player.ready=msg.ready;
        break;
      case 'start': {
        const rival=this.players.get(msg.rival);
        check(!m && id===this.host && player.ready && rival && rival!==player && rival.ready,'El anfitrión y su rival deben estar preparados.');
        const format=msg.format??'singles';
        if(player.competitive||rival.competitive||!['singles','doubles'].includes(format)){
          check(player.competitive===format&&rival.competitive===format,'Ambos deben preparar su equipo para el mismo formato competitivo.');
          const {simulator,CompetitiveMatch}=await import('../online/competitive.mjs?v=14');
          const competition=new CompetitiveMatch(await simulator(),format,player.team,rival.team);
          this.match={id:crypto.randomUUID(),sides:{p:id,a:rival.id},competition,
            state:competition.snapshot('p').state,notice:''};
          break;
        }
        check(format==='singles'||Math.min(player.team.length,rival.team.length)>=2,'Los combates dobles requieren dos Pokémon por equipo.');
        const side=p=>({team:structuredClone(p.team),i:0,...(format==='doubles'?{j:1}:{}),megaUsed:false});
        const state={p:side(player),a:side(rival),turn:0,over:null,format,field:{},labels:{p:player.name,a:rival.name}};
        const events=[],revealed={p:new Set([0]),a:new Set([0])};
        if(format==='doubles')for(const s of ['p','a'])revealed[s].add(1);
        const engine=this.createEngine(state,this.record(state,events,s=>revealed[s[0]].add(state[s[0]][s.length===1?"i":"j"])),this.rng);
        await engine.start();
        this.match={id:crypto.randomUUID(),sides:{p:id,a:rival.id},actions:Object.create(null),state,engine,events,revealed,revision:0,notice:''};
        break;
      }
      case 'action': {
        if(m?.competition){
          const side=id===m.sides.p?'p':id===m.sides.a?'a':null;
          check(side&&msg.match===m.id&&msg.revision===m.competition.revision,'La fase ya no está disponible.');
          m.competition.act(side,msg.kind,msg.choice);
          if(msg.kind==='resign')m.notice='Un jugador se ha rendido.';
          break;
        }
        check(m && !m.state.over && !m.state.busy && msg.match===m.id && msg.turn===m.state.turn &&
          (msg.revision===m.revision || msg.revision===undefined && m.revision===m.state.turn && m.state.format==='singles'),'El turno ya no está disponible.');
        const side=id===m.sides.p?'p':id===m.sides.a?'a':null;
        check(side,'Estás como espectador.');
        if(msg.kind==='resign') {
          m.state.over=m.engine.other(side);
          m.notice='Un jugador se ha rendido.';
          break;
        }
        if(msg.kind==='cancel'){
          check(Object.hasOwn(m.actions,id),'No hay una acción pendiente.');
          delete m.actions[id];
          break;
        }
        check(!Object.hasOwn(m.actions,id),'Ya elegiste una acción.');
        const forced=['p','a'].some(s=>m.engine.required(s).length);
        check(forced===(msg.kind==='replace'),'Elige una acción para la fase actual.');
        check(forced||['choose','move','switch'].includes(msg.kind),'Acción inválida.');
        const choices=msg.actions??(m.state.format==='singles'&&!forced?[{t:msg.kind,i:msg.index,mega:msg.mega===true,slot:side}]:null);
        check(m.engine.valid(side,choices,forced)&&choices.length>0,'Acción inválida.');
        m.actions[id]=choices;
        const ready=s=>m.actions[m.sides[s]]|| (forced&&!m.engine.required(s).length?[]:null);
        if(ready('p') && ready('a')) {
          m.events.length=0;
          await m.engine[forced?'replace':'turn'](ready('p'),ready('a'));
          m.actions=Object.create(null);
          m.revision++;
          if (!m.state.over && m.state.turn>=120 && !m.state.resumeTurn && !['p','a'].some(s=>m.engine.required(s).length)) {
            const diff=m.engine.hpPct('p')-m.engine.hpPct('a');
            m.state.over=Math.abs(diff)<1e-9?'draw':diff>0?"p":"a";
          }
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
      if(m.competition)m.competition.disconnect(id===m.sides.p?'p':'a');
      else m.state.over=id===m.sides.p?'a':'p';
      m.notice='El rival se ha desconectado.';
    }
    if (this.host===id) this.host=null;
  }
}
