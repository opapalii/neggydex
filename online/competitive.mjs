export const formats={
  gen9ou:{name:'Individual 6v6 · OU (SV)',count:6},
  gen9bssregi:{name:'Individual 3v3 · Reg. I (SV)',count:3,preview:true},
  gen9doublesou:{name:'Dobles 6v6 · DUO (SV)',count:6,doubles:true},
  gen9vgc2024regg:{name:'VGC 4v4 · Regulación G (SV)',count:4,preview:true,doubles:true},
  gen9vgc2025regi:{name:'VGC 4v4 · Regulación I (SV)',count:4,preview:true,doubles:true},
  gen7ou:{name:'Individual 6v6 · OU (USUM)',count:6}
};
const ids={p:'p1',a:'p2'};
const slotOf=value=>{
  const match=/^p([12])([ab]): /.exec(value);
  return match?(match[1]==='1'?'p':'a')+(match[2]==='b'?'2':''):null;
};
const sideOf=value=>/^p1(?::|$)/.test(value)?'p':/^p2(?::|$)/.test(value)?'a':null;
const normalize=name=>String(name).toLowerCase().replace(/[^a-z0-9]/g,'');
const stats=['hp','atk','def','spa','spd','spe'];
const stageNames={atk:'Ataque',def:'Defensa',spa:'At. Esp.',spd:'Def. Esp.',spe:'Velocidad',accuracy:'Precisión',evasion:'Evasión'};
const statusNames={brn:'quemadura',par:'parálisis',psn:'envenenamiento',tox:'envenenamiento grave',slp:'sueño',frz:'congelación'};
const fieldNames={raindance:'Lluvia',sunnyday:'Sol',sandstorm:'Tormenta de arena',snow:'Nieve',hail:'Granizo',
  electricterrain:'Campo eléctrico',grassyterrain:'Campo de hierba',mistyterrain:'Campo de niebla',psychicterrain:'Campo psíquico',
  trickroom:'Espacio Raro',tailwind:'Viento Afín',stealthrock:'Trampa Rocas',spikes:'Púas',toxicspikes:'Púas Tóxicas',stickyweb:'Red Viscosa'};
const fieldDuration={trickroom:5,tailwind:4};

let loaded;
export function simulator(){
  return loaded??=(typeof window==='undefined'?import('@pkmn/sim'):import('../assets/showdown-sim.mjs'));
}
function check(ok,message){if(!ok)throw Error(message)}
export function moveInfo(Dex,move){
  const m=Dex.moves.get(move);
  check(m.exists,'Movimiento desconocido: '+move+'.');
  return {slug:m.name.toLowerCase().replace(/[^a-z0-9 -]/g,'').replace(/ +/g,'-'),n:m.name,t:m.type.toLowerCase(),
    c:m.category.toLowerCase(),p:m.basePower,a:m.accuracy===true?null:m.accuracy,pp:m.pp,max:m.pp,desc:m.shortDesc};
}
function numericStats(value,max,name){
  if(value==null)return undefined;
  check(typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,v])=>stats.includes(key)&&Number.isInteger(v)&&v>=0&&v<=max),
    name+' fuera de rango.');
  if(name==='EV')check(Object.values(value).reduce((a,b)=>a+b,0)<=510,'Los EV superan el total de 510.');
  return {...value};
}
export function rosterSets(sim,slots,format){
  check(Array.isArray(slots)&&slots.length>0&&slots.length<=6,'El equipo debe tener entre uno y seis Pokémon.');
  const dex=format?sim.Dex.forFormat(format):sim.Dex;
  const byId=new Map(dex.species.all().filter(s=>(!s.forme||s.name===s.baseSpecies)&&s.num>0&&s.num<=1025).map(s=>[s.num,s]));
  return slots.map((slot,i)=>{
    const moves=slot?.moves??slot?.mv?.map(m=>m.slug);
    check(slot&&Number.isInteger(slot.id)&&Array.isArray(moves)&&moves.length>=1&&moves.length<=4,'Puesto '+(i+1)+' sin movimientos válidos.');
    check(moves.every(x=>typeof x==='string'&&x.length<=60),'Movimiento inválido en el puesto '+(i+1)+'.');
    const spec=dex.species.get(slot.species??byId.get(slot.id)?.name??'');
    check(spec.exists&&spec.num===slot.id&&slot.id>=1&&slot.id<=1025,'Especie o forma inválida en el puesto '+(i+1)+'.');
    for(const key of ['item','ability','nature','teraType','nickname','gender']){
      check(slot[key]==null||typeof slot[key]==='string'&&slot[key].length<=60&&!/[|\u0000-\u001f]/.test(slot[key]),'Dato inválido en '+spec.name+'.');
    }
    const item=slot.item?.startsWith('mega:')?dex.species.get(slot.item.slice(5)).requiredItems?.[0]:slot.item;
    check(!slot.item||item&&dex.items.get(item).exists,'Objeto inválido en '+spec.name+'.');
    const ability=slot.ability||spec.abilities['0'];
    check(dex.abilities.get(ability).exists,'Habilidad inválida en '+spec.name+'.');
    check(!slot.nature||dex.natures.get(slot.nature).exists,'Naturaleza inválida en '+spec.name+'.');
    check(!slot.teraType||dex.types.get(slot.teraType).exists,'Teratipo inválido en '+spec.name+'.');
    check(slot.level==null||Number.isInteger(slot.level)&&slot.level>=1&&slot.level<=100,'Nivel inválido en '+spec.name+'.');
    check(slot.happiness==null||Number.isInteger(slot.happiness)&&slot.happiness>=0&&slot.happiness<=255,'Amistad inválida en '+spec.name+'.');
    check(slot.shiny==null||typeof slot.shiny==='boolean','Indicador variocolor inválido.');
    check(!slot.gender||['M','F','N'].includes(slot.gender),'Género inválido en '+spec.name+'.');
    check(moves.every(m=>dex.moves.get(m).exists),'Movimiento desconocido en '+spec.name+'.');
    check(new Set(moves.map(m=>dex.moves.get(m).id)).size===moves.length,'Movimiento duplicado en '+spec.name+'.');
    const evs=numericStats(slot.evs,252,'EV');
    return {species:spec.name,name:slot.nickname||spec.name,item:item||'',ability,nature:slot.nature||'Serious',
      moves:moves.map(m=>dex.moves.get(m).name),evs:format&&!Object.values(evs??{}).some(Boolean)?{hp:1}:evs,ivs:numericStats(slot.ivs,31,'IV'),
      level:slot.level??(format?.includes('reg')?50:100),teraType:slot.teraType,gender:slot.gender,shiny:slot.shiny,happiness:slot.happiness};
  });
}
export function validateRoster(sim,slots,format){
  const config=typeof format==='string'&&Object.hasOwn(formats,format)?formats[format]:null;
  check(config,'Formato competitivo desconocido.');
  const sets=rosterSets(sim,slots,format);
  check(sets.length>=config.count,'Este formato requiere al menos '+config.count+' Pokémon.');
  const problems=sim.TeamValidator.get(format).validateTeam(sets);
  check(!problems,problems?.join('\n'));
  return sets;
}
export function importRoster(sim,text){
  check(typeof text==='string'&&text.trim()&&text.length<=16000,'Introduce un equipo en formato Showdown.');
  const sets=sim.Teams.import(text);
  check(sets?.length>0&&sets.length<=6,'Importa entre uno y seis Pokémon.');
  const slots=sets.map(s=>{
    const d=sim.Dex.species.get(s.species);
    const {name,species,item,moves,ability,nature,evs,ivs,level,teraType,gender,shiny,happiness}=s;
    return Object.fromEntries(Object.entries({id:d.num,species,nickname:name===species?undefined:name,item,ability,nature,
      evs,ivs,level,teraType,gender,shiny,happiness,mv:moves.map(m=>{const {slug,n,t,c}=moveInfo(sim.Dex,m);return {slug,n,t,c}})}).filter(([,v])=>v!==undefined&&v!==''));
  });
  rosterSets(sim,slots);
  return slots;
}
export function exportRoster(sim,slots){return sim.Teams.export(rosterSets(sim,slots));}

function health(mon,value){
  const match=/^(\d+)(?:\/(\d+))?(?: (\w+))?$/.exec(value);
  if(!match)return;
  mon.hp=Number(match[1]);
  if(match[2])mon.maxHp=Number(match[2]);
  mon.fainted=match[3]==='fnt'||!mon.hp;
  mon.status=statusNames[match[3]]?match[3]:null;
}

function visibleSpecies(Dex,details){
  const [name,...parts]=details.split(', ');
  const d=Dex.species.get(name);
  if(!d.exists||d.num<1||d.num>1025)return null;
  const level=parts.find(x=>/^L\d+$/.test(x));
  return {id:d.num,key:d.spriteid,name:d.name,lv:Number(level?.slice(1)??100),types:d.types.map(t=>t.toLowerCase()),
    hp:100,maxHp:100,stg:{},mv:[],revealedMoves:[],fainted:false};
}

function projection(sim,format){
  const doubles=!!formats[format].doubles;
  const side=()=>({team:[],preview:[],i:0,...(doubles?{j:1}:{}),remaining:formats[format].count});
  const board={p:side(),a:side(),format:doubles?'doubles':'singles',field:{},turn:0,over:null,competitive:true};
  let effectiveness=1,critical=false;
  const known={p:new Map(),a:new Map()};
  return {board,read(lines){
    const events=[];
    const say=(text,kind)=>events.push(['say',text,kind]);
    const field=()=>events.push(['field',structuredClone(board.field)]);
    for(const line of lines){
      const [,type,who,arg,data,extra]=line.split('|');
      const slot=slotOf(who??'');
      const s=slot?.[0]??sideOf(who??'');
      const index=slot?.length===2?1:0;
      const mon=slot&&board[s].team[index];
      const name=mon?.name??who?.split(': ').at(-1)??'';
      const effect=value=>String(value??'').replace(/^(move|item|ability): /,'');
      for(const field of [arg,data,extra]){
        const ability=/^\[from\] ability: (.+)$/.exec(field??'');
        const item=/^\[from\] item: (.+)$/.exec(field??'');
        if(!ability&&!item)continue;
        const source=slotOf((line.split('|').find(x=>x.startsWith('[of] '))??'').slice(5))||slot;
        const actor=source&&board[source[0]].team[source.length===2?1:0];
        const key=ability?'shownAbility':'shownItem',value=(ability??item)[1];
        if(actor&&actor[key]!==value){
          actor[key]=value;events.push(['detail',source,{[key]:value}]);
          say(actor.name+' · '+value+'.',ability?'ability':'item');
        }
      }
      switch(type){
        case 'poke': {
          const preview=visibleSpecies(sim.Dex,arg);
          if(preview&&s)board[s].preview.push({id:preview.id,name:preview.name});
          break;
        }
        case 'teamsize': if(s)board[s].remaining=+arg;break;
        case 'turn':
          board.turn=+who;
          events.push(['turn',board.turn]);
          if(Object.keys(board.field).length){
            for(const e of Object.values(board.field))e.elapsed=Math.max(0,board.turn-e.started);
            field();
          }
          break;
        case 'switch': case 'drag': case 'replace': {
          const visible=visibleSpecies(sim.Dex,arg);
          if(!s||!visible)break;
          if(type!=='replace'&&mon&&!mon.fainted){events.push(['leave',slot]);say(name+' se retiró.','switch')}
          health(visible,data);
          const key=who.slice(5)+'|'+visible.name;
          const previous=known[s].get(key);
          if(previous){
            visible.revealedMoves=[...previous.revealedMoves];
            visible.shownAbility=previous.shownAbility;
            visible.shownItem=previous.shownItem;
          }
          known[s].set(key,visible);
          board[s].team[index]=visible;
          events.push(['switchIn',slot,index,structuredClone(visible)]);
          events.push(['enter',slot]);
          say(visible.name+' entró al combate.','switch');
          break;
        }
        case 'move': {
          critical=false;effectiveness=1;
          const move=sim.Dex.moves.get(arg);
          if(!slot||!mon||!move.exists)break;
          if(!mon.revealedMoves.includes(move.name))mon.revealedMoves.push(move.name);
          say(name+' usó '+move.name+'.','move');
          const spread=line.split('|').find(x=>x.startsWith('[spread] '))?.slice(9).split(',').map(p=>slotOf(p+': ')).filter(Boolean)??[];
          const target=slotOf(data??'')||slot;
          for(const dst of spread.length?spread:[target]){
            events.push(['attack',slot,moveInfo(sim.Dex,arg),dst]);
          }
          events.push(['detail',slot,{revealedMoves:[...mon.revealedMoves]}]);
          break;
        }
        case '-crit': critical=true;break;
        case '-supereffective': effectiveness=2;break;
        case '-resisted': effectiveness=.5;break;
        case '-immune': say(name+' es inmune.','status');break;
        case '-miss': if(slot)events.push(['miss',slot,slotOf(arg??'')||slot]);say('El ataque falló.','status');break;
        case '-damage': case '-heal': {
          if(!mon)break;
          const before=mon.hp;
          health(mon,arg);
          if(type==='-damage'&&!data?.startsWith('[from]')){
            events.push(['hit',slot,mon.hp,{dmg:Math.max(0,before-mon.hp),eff:effectiveness,crit:critical}]);critical=false;effectiveness=1;
          }else{
            events.push(['hp',slot,mon.hp]);
            if(data?.startsWith('[from] '))say(name+' · '+effect(data.slice(7))+'.',data.includes('item:')?'item':type==='-heal'?'heal':'damage');
          }
          break;
        }
        case 'faint':
          if(mon){mon.fainted=true;mon.hp=0;board[s].remaining=Math.max(0,board[s].remaining-1);events.push(['faint',slot]);say(name+' se debilitó.','damage')}
          break;
        case '-status': case '-curestatus':
          if(mon){
            mon.status=type==='-status'?arg:null;
            events.push(['hud',slot,mon.status,{...mon.stg}]);
            const label=statusNames[arg]??arg;
            say(type==='-status'?name+' sufre '+label+'.':name+' se recuperó de '+label+'.','status');
          }
          break;
        case '-boost': case '-unboost': case '-setboost':
          if(mon&&stageNames[arg]){
            const change=(type==='-unboost'?-1:1)*Number(data);
            mon.stg[arg]=type==='-setboost'?change:(mon.stg[arg]??0)+change;
            events.push(['hud',slot,mon.status,{...mon.stg}]);
            events.push(['pop',slot,stageNames[arg]+(change<0?' ▼':' ▲'),change<0?'pop-down':'pop-up']);
            say(name+' · '+stageNames[arg]+' '+(change>0?'+':'')+change+'.','stats');
          }
          break;
        case '-clearboost': case '-clearallboost':
          for(const side of ['p','a'])for(const [i,m] of board[side].team.entries())if(m&&(type==='-clearallboost'||m===mon)){
            m.stg={};events.push(['hud',side+(i?'2':''),m.status,{}]);
          }
          say('Se restablecieron los cambios de estadísticas.','stats');break;
        case '-ability': case '-item': case '-enditem':
          if(mon){
            const key=type==='-ability'?'shownAbility':'shownItem';
            mon[key]=arg;events.push(['detail',slot,{[key]:arg}]);
          }
          say(name+' · '+arg+'.',type==='-ability'?'ability':'item');break;
        case '-weather': case '-fieldstart': case '-fieldend': case '-sidestart': case '-sideend': {
          const weather=type==='-weather';
          if(weather&&arg==='[upkeep]')break;
          const id=normalize(effect(weather?who:type.startsWith('-side')?arg:who));
          const key=weather?'weather':(s?s+'-':'')+id;
          const ended=(weather&&id==='none')||type.endsWith('end');
          const label=fieldNames[id]??effect(weather?who:type.startsWith('-side')?arg:who);
          if(ended){if(board.field[key])say('Terminó '+board.field[key].label+'.','field');delete board.field[key]}
          else {
            const previous=board.field[key];
            const layers=previous&&['spikes','toxicspikes'].includes(id)?previous.layers+1:1;
            board.field[key]={slug:id,label,started:Math.max(1,board.turn),duration:fieldDuration[id],elapsed:0,layers};
            say(label+'.','field');
          }
          field();break;
        }
        case 'detailschange': case '-formechange':
          if(mon){
            const form=visibleSpecies(sim.Dex,arg);
            if(form){
              const value={name:form.name,key:form.key,types:form.types,lv:form.lv,visualForm:true};
              Object.assign(mon,value);events.push(['transform',slot,value]);
              say(name+' cambió de forma.','status');
            }
          }
          break;
        case '-typechange':
          if(mon){
            const types=arg.split('/').map(t=>t.toLowerCase().trim()).filter(t=>t!=='stellar'&&sim.Dex.types.get(t).exists);
            if(types.length){mon.types=types;events.push(['detail',slot,{types}])}
          }
          break;
        case '-zpower':
          if(mon){events.push(['transform',slot,{zPower:true}]);say(name+' concentró energía Z.','status')}
          break;
        case '-terastallize':
          if(mon){mon.tera=arg;events.push(['transform',slot,{tera:arg}]);say(name+' se teracristalizó en '+arg+'.','status')}
          break;
        case '-activate': case '-start': case '-end': case 'cant': case '-fail': case '-singleturn':
          if(arg&&slot){
            const value=effect(arg),kind=arg.startsWith('ability:')?'ability':arg.startsWith('item:')?'item':'status';
            if(mon&&kind!=='status'){
              const key=kind==='ability'?'shownAbility':'shownItem';
              mon[key]=value;events.push(['detail',slot,{[key]:value}]);
            }
            say(name+' · '+value+'.',kind);
          }
          break;
        case 'win': board.over=who==='Marea P1'?'p':'a';break;
        case 'tie': board.over='draw';break;
      }
    }
    return events;
  }};
}

export class CompetitiveMatch{
  constructor(sim,format,p,a,seed){
    this.sim=sim;
    this.format=format;
    const teamP=validateRoster(sim,p,format),teamA=validateRoster(sim,a,format);
    this.battle=new sim.Battle({formatid:format,seed,
      p1:{name:'Marea P1',team:teamP},p2:{name:'Marea P2',team:teamA}});
    this.views={p:projection(sim,format),a:projection(sim,format)};
    this.revision=0;
    this.submitted=new Set();
    this.offset=0;
    this.flush();
    for(const side of ['p','a']){
      this.views[side].board.p.remaining=teamP.length;
      this.views[side].board.a.remaining=teamA.length;
    }
  }

  flush(){
    const log=this.battle.log;
    for(const [side,channel] of [['p',1],['a',2]]){
      const lines=this.sim.extractChannelMessages(log.slice(this.offset).join('\n'),[channel])[channel];
      this.views[side].events=this.views[side].read(lines);
    }
    this.offset=log.length;
  }

  snapshot(side){
    const view=this.views[side],request=this.battle.getSide(ids[side]).activeRequest;
    return {state:view.board,events:view.events,revision:this.revision,competitive:this.format,
      submitted:this.submitted.has(side),request:request&&!this.battle.ended?request:null,
      canCancel:!this.battle.getSide(ids[side]).choice.cantUndo};
  }

  act(side,kind,choice,ai=false){
    check(!this.battle.ended,'El combate ya terminó.');
    const player=this.battle.getSide(ids[side]);
    if(kind==='resign'){
      this.battle.win(ids[side==='p'?'a':'p']);
    }else if(kind==='cancel'){
      check(this.submitted.has(side)&&!player.choice.cantUndo,'La selección ya no se puede cancelar.');
      this.battle.undoChoice(ids[side]);this.submitted.delete(side);
      return;
    }else{
      check(kind==='competitive'&&!this.submitted.has(side)&&player.requestState,'La acción ya no está disponible.');
      check(ai&&choice==='default'||typeof choice==='string'&&choice.length<=100&&/^(?:team [1-6]{1,6}|(?:move [1-4](?: -?[12])?(?: mega| terastallize| zmove)?|switch [1-6]|pass)(?:, (?:move [1-4](?: -?[12])?(?: mega| terastallize| zmove)?|switch [1-6]|pass))?)$/.test(choice),'Selección inválida.');
      const request=player.activeRequest;
      if(request.teamPreview&&choice!=='default'){
        const picks=choice.startsWith('team ')?[...choice.slice(5)].map(Number):[];
        check(picks.length===(request.maxChosenTeamSize??request.side.pokemon.length)&&new Set(picks).size===picks.length&&
          picks.every(i=>i<=request.side.pokemon.length),'Revisa la selección y el orden del equipo.');
      }
      if(!this.battle.choose(ids[side],choice)){
        const error=player.choice.error;
        player.clearChoice();
        throw Error(error||'Selección no admitida por el formato.');
      }
      if(!this.battle.ended&&player.activeRequest===request){this.submitted.add(side);return}
    }
    this.submitted.clear();
    this.revision++;
    if(this.battle.turn>=120&&!this.battle.ended)this.battle.tie();
    this.flush();
  }

  disconnect(side){
    if(!this.battle.ended)this.act(side,'resign');
  }
}
