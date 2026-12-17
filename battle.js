const CH={normal:{rock:.5,ghost:0,steel:.5},fire:{fire:.5,water:.5,grass:2,ice:2,bug:2,rock:.5,dragon:.5,steel:2},water:{fire:2,water:.5,grass:.5,ground:2,rock:2,dragon:.5},electric:{water:2,electric:.5,grass:.5,ground:0,flying:2,dragon:.5},grass:{fire:.5,water:2,grass:.5,poison:.5,ground:2,flying:.5,bug:.5,rock:2,dragon:.5,steel:.5},ice:{fire:.5,water:.5,grass:2,ice:.5,ground:2,flying:2,dragon:2,steel:.5},fighting:{normal:2,ice:2,poison:.5,flying:.5,psychic:.5,bug:.5,rock:2,ghost:0,dark:2,steel:2,fairy:.5},poison:{grass:2,poison:.5,ground:.5,rock:.5,ghost:.5,steel:0,fairy:2},ground:{fire:2,electric:2,grass:.5,poison:2,flying:0,bug:.5,rock:2,steel:2},flying:{electric:.5,grass:2,fighting:2,bug:2,rock:.5,steel:.5},psychic:{fighting:2,poison:2,psychic:.5,dark:0,steel:.5},bug:{fire:.5,grass:2,fighting:.5,poison:.5,flying:.5,psychic:2,ghost:.5,dark:2,steel:.5,fairy:.5},rock:{fire:2,ice:2,fighting:.5,ground:.5,flying:2,bug:2,steel:.5},ghost:{normal:0,psychic:2,ghost:2,dark:.5},dragon:{dragon:2,steel:.5,fairy:0},steel:{fire:.5,water:.5,electric:.5,ice:2,rock:2,steel:.5,fairy:2},dark:{fighting:.5,psychic:2,ghost:2,dark:.5,fairy:.5},fairy:{fire:.5,fighting:2,poison:.5,dragon:2,dark:2,steel:.5}};
const baseDamage=(L,pow,A,D)=>Math.floor(Math.floor((Math.floor(2*L/5)+2)*pow*A/D)/50)+2;
const rollDamage=(base,i,mult)=>Math.floor(Math.floor(base*i/100)*mult);
const typeEff=(mt,dt)=>dt.reduce((m,t)=>m*((CH[mt]&&CH[mt][t]!==undefined)?CH[mt][t]:1),1);
const SELF_DROP=new Set(['close-combat','overheat','draco-meteor','leaf-storm','psycho-boost','superpower','hammer-arm','fleur-cannon','v-create','scale-shot','clanging-scales','armor-cannon','make-it-rain','headlong-rush','spin-out','ice-hammer']);
const AIL={paralysis:'par',burn:'brn',poison:'psn',sleep:'slp',freeze:'frz'};
const STK={attack:'atk',defense:'def','special-attack':'spa','special-defense':'spd',speed:'spe',accuracy:'acc',evasion:'eva'};
const STN={atk:'Ataque',def:'Defensa',spa:'Ataque Esp.',spd:'Defensa Esp.',spe:'Velocidad',acc:'Precisión',eva:'Evasión'};
const STM={brn:'se quemó',par:'está paralizado: le costará moverse',psn:'fue envenenado',tox:'fue gravemente envenenado',slp:'se durmió',frz:'se congeló'};
const STL={brn:'QUE',par:'PAR',psn:'ENV',tox:'TOX',slp:'DOR',frz:'CON'};
const zeroStages=()=>({atk:0,def:0,spa:0,spd:0,spe:0,acc:0,eva:0});
const STRUGGLE={slug:'struggle',n:'Forcejeo',t:'normal',c:'physical',p:50,a:null,pp:1,pr:0,nt:1,rec:25,ail:'none',ailC:0,crit:0,drain:0,heal:0,flinch:0,minH:1,maxH:1,sc:0,st:[],tg:'random-opponent'};

const teamOf=slot=>slot[0];
const activeIndex=(B,slot)=>slot.length===1?B[slot].i:B[teamOf(slot)].j;
const activeSlots=(B,side)=>B.format==='doubles'?[side,side+'2']:[side];
const living=m=>m && !m.fainted && m.hp>0;
const FIELD_MOVES={
  'rain-dance':['weather','Lluvia'],'sunny-day':['weather','Sol'],'sandstorm':['weather','Tormenta de arena'],hail:['weather','Granizo'],'snowscape':['weather','Nieve'],
  'electric-terrain':['terrain','Campo eléctrico'],'grassy-terrain':['terrain','Campo de hierba'],'misty-terrain':['terrain','Campo de niebla'],'psychic-terrain':['terrain','Campo psíquico'],
  'trick-room':['room','Espacio Raro']
};
const ENTRY_WEATHER={drizzle:'rain-dance',drought:'sunny-day','sand-stream':'sandstorm','snow-warning':'hail'};
const ABILITY_NAMES={drizzle:'Llovizna',drought:'Sequía','sand-stream':'Chorro Arena','snow-warning':'Nevada',intimidate:'Intimidación',levitate:'Levitación'};
const grounded=m=>!m.types.includes('flying')&&m.ability!=='levitate';
const PIVOTS=new Set(['u-turn','volt-switch','flip-turn','parting-shot','teleport']);
const PHAZE=new Set(['roar','whirlwind','dragon-tail','circle-throw']);
const POWDER=new Set(['spore','poison-powder','sleep-powder','stun-spore']);

const battleRandom=()=>crypto.getRandomValues(new Uint32Array(1))[0]/2**32;
function createBattleEngine(B,UI,rng=()=>Math.random()){
let queue=[];
let pending=[];
const slots=()=>['p','a'].flatMap(side=>activeSlots(B,side));
const guards=(s)=>B[teamOf(s)];
const BE={
  other:s=>teamOf(s)==='p'?'a':'p',
  slots:side=>activeSlots(B,side),
  tn:()=>B.labels?.a??(B.trainer?B.trainer.cls+' '+B.trainer.name:'El entrenador rival'),
  act:s=>guards(s).team[activeIndex(B,s)],
  nm:(m,s)=>B.labels?m.name+' de '+B.labels[teamOf(s)]:teamOf(s)==='a'?m.name+' rival':m.name,
  stg:v=>v>=0?(2+v)/2:2/(2-v),
  eff(m,k,ignoreStage=false){
    let v=m.st[k]*(ignoreStage?1:BE.stg(m.stg[k]));
    const item=m.item?.k;
    if(k==='spe'&&m.status==='par')v*=.25;
    if(k==='spe'&&item==='choicescarf')v*=1.5;
    if(k==='spd'&&item==='assaultvest')v*=1.5;
    return v;
  },
  canSelect(m,i){return m.mv[i]?.pp>0&&(m.lock==null||m.lock===i)&&(m.item?.k!=='assaultvest'||m.mv[i].c!=='status')},
  canChoose(s,i){const mon=BE.act(s);return BE.canSelect(mon,i)&&BE.targets(s,mon.mv[i]).length>0},
  accuracy(att,def,mv){
    if(mv.a==null||mv.slug==='toxic'&&att.types.includes('poison'))return 100;
    const evasion=mv.tg==='user'?0:def.stg.eva??0;
    const stage=Math.max(-6,Math.min(6,(att.stg.acc??0)-evasion));
    return Math.min(100,mv.a*(3+Math.max(0,stage))/(3+Math.max(0,-stage)));
  },
  moveOf:(s,i)=>i<0?{...STRUGGLE}:BE.act(s).mv[i],
  alive:s=>guards(s).team.map((m,i)=>living(m)?i:-1).filter(i=>i>=0),
  bench:s=>BE.alive(s).filter(i=>!activeSlots(B,teamOf(s)).some(slot=>activeIndex(B,slot)===i)),
  required:side=>pending.filter(s=>teamOf(s)===side),
  targets(s,mv){
    const others=activeSlots(B,BE.other(s)),allies=activeSlots(B,teamOf(s)).filter(slot=>slot!==s);
    switch(mv.tg){
      case 'user': case 'users-field': case 'entire-field': case 'opponents-field': return [s];
      case 'ally': return allies.filter(slot=>living(BE.act(slot)));
      case 'user-or-ally': case 'user-and-allies': return [s,...allies.filter(slot=>living(BE.act(slot)))];
      case 'all-other-pokemon': case 'all-pokemon': return slots().filter(slot=>(slot!==s||mv.tg==='all-pokemon')&&living(BE.act(slot)));
      case 'selected-pokemon': return [...others,...allies].filter(slot=>living(BE.act(slot)));
      default: return others.filter(slot=>living(BE.act(slot)));
    }
  },
  autoTarget:mv=>['user','users-field','entire-field','opponents-field','user-and-allies','all-other-pokemon','all-pokemon','all-opponents','random-opponent'].includes(mv.tg),
  valid(side,actions,forced=false){
    if(!Array.isArray(actions))return false;
    const required=forced?BE.required(side):activeSlots(B,side).filter(s=>living(BE.act(s)));
    const indices=new Set();
    return actions.length===required.length&&actions.every((ac,j)=>{
      const s=required[j],m=BE.act(s);
      if(!ac||ac.slot!==s||!Number.isInteger(ac.i)||(ac.mega!=null&&typeof ac.mega!=='boolean'))return false;
      if(ac.t==='switch'){
        if(ac.mega||ac.target!=null||!BE.bench(s).includes(ac.i)||indices.has(ac.i))return false;
        indices.add(ac.i);return true;
      }
      if(forced||ac.t!=='move'||(ac.i===-1?m.mv.some((_,i)=>BE.canChoose(s,i)):!BE.canChoose(s,ac.i)))return false;
      if(ac.mega&&(!m.mega||m.megaOn||guards(s).megaUsed||actions.filter(x=>x?.mega).length!==1))return false;
      const mv=BE.moveOf(s,ac.i),targets=BE.targets(s,mv);
      return BE.autoTarget(mv)?ac.target==null:ac.target==null?(targets.length===1):targets.includes(ac.target);
    });
  },
  hpPct:s=>guards(s).team.reduce((x,m)=>x+m.hp/m.maxHp,0)/guards(s).team.length,
  /* Mismo cálculo que la calculadora: baseDamage · STAB · efectividad · crítico · quemadura · variación 85-100 */
  calc(att,def,mv,o={}){
    const ph=mv.c==='physical',attack=ph?'atk':'spa',defense=ph?'def':'spd';
    const base=baseDamage(att.lv,mv.p,BE.eff(att,attack,o.crit&&att.stg[attack]<0),BE.eff(def,defense,o.crit&&def.stg[defense]>0));
    const eff=mv.nt?1:mv.t==='ground'&&def.ability==='levitate'?0:typeEff(mv.t,def.types),stab=!mv.nt&&att.types.includes(mv.t)?1.5:1;
    const it=att.item||{},ik=it.k;let im=1;if(ik==='lifeorb')im=1.3;else if(ik==='choiceband'&&ph)im=1.5;else if(ik==='choicespecs'&&!ph)im=1.5;else if(ik==='muscleband'&&ph)im=1.1;else if(ik==='wiseglasses'&&!ph)im=1.1;else if(ik==='expertbelt'&&eff>1)im=1.2;else if(it.kind==='type'&&it.t===mv.t)im=1.2;
    const weather=B.field?.weather?.slug;
    const weatherMod=mv.t==='water'?(weather==='rain-dance'?1.5:weather==='sunny-day'?.5:1):mv.t==='fire'?(weather==='sunny-day'?1.5:weather==='rain-dance'?.5:1):1;
    const terrain=B.field?.terrain?.slug;
    const terrainMod=grounded(att)&&((terrain==='electric-terrain'&&mv.t==='electric')||
      (terrain==='grassy-terrain'&&mv.t==='grass')||(terrain==='psychic-terrain'&&mv.t==='psychic'))?1.3:1;
    const fieldDefense=grounded(def)?(terrain==='misty-terrain'&&mv.t==='dragon'||terrain==='grassy-terrain'&&['earthquake','bulldoze','magnitude'].includes(mv.slug)?.5:1):1;
    const mult=stab*eff*im*weatherMod*terrainMod*fieldDefense*(o.spread?.75:1)*(o.crit?1.5:1)*(att.status==='brn'&&ph?.5:1);
    return {eff,dmg:eff===0?0:Math.max(1,rollDamage(base,o.rnd||100,mult))};
  },
  hits(mv){if(mv.minH===mv.maxH)return mv.minH;if(mv.minH===2&&mv.maxH===5){const r=rng();return r<.375?2:r<.75?3:r<.875?4:5}return mv.minH+Math.floor(rng()*(mv.maxH-mv.minH+1))},

  async canMove(s){
    const m=BE.act(s),n=BE.nm(m,s);
    if(m.flinch){m.flinch=false;await UI.say(`${n} no pudo moverse por el retroceso.`);return false}
    if(m.status==='slp'){
      if(m.sl-- > 0){await UI.pop(s,'Zzz','st-slp');await UI.say(`${n} está profundamente dormido.`);return false}
      m.status=null;UI.hud(s);await UI.say(`¡${n} se despertó!`);
    }
    if(m.status==='frz'){
      if(rng()<.2){m.status=null;UI.hud(s);await UI.say(`¡${n} se descongeló!`)}
      else{await UI.say(`${n} está congelado y no puede moverse.`);return false}
    }
    if(m.status==='par'&&rng()<.25){await UI.pop(s,'PAR','st-par');await UI.say(`${n} está paralizado y no puede moverse.`);return false}
    return true;
  },
  /* Aplica un estado alterado (brn/par/psn/tox/frz/slp) al mon activo; respeta inmunidades de tipo y de terreno */
  async inflict(s,st,loud){
    const m=BE.act(s),imm={brn:['fire'],par:['electric'],psn:['poison','steel'],tox:['poison','steel'],frz:['ice'],slp:[]}[st];
    const terrain=B.field?.terrain?.slug;
    if(grounded(m)&&(terrain==='misty-terrain'||terrain==='electric-terrain'&&st==='slp')){
      if(loud)await UI.say(`¡El terreno protegió a ${BE.nm(m,s)}!`);
      return false;
    }
    if(m.status||m.hp<=0||imm.some(t=>m.types.includes(t))){if(loud)await UI.say(m.status?`¡${BE.nm(m,s)} ya tiene un estado alterado!`:`¡No afecta a ${BE.nm(m,s)}!`);return false}
    m.status=st;m.sl=st==='slp'?1+Math.floor(rng()*3):0;m.tx=1;UI.hud(s);
    await UI.pop(s,STL[st],'st-'+st);await UI.say(`${BE.nm(m,s)} ${STM[st]}.`);return true;
  },
  async stages(s,list){
    const m=BE.act(s);let did=false;
    for(const [stat,ch] of list){
      const k=STK[stat];if(!k)continue;
      const nv=Math.max(-6,Math.min(6,(m.stg[k]??0)+ch));
      if(nv===m.stg[k]){await UI.say(`¡${STN[k]} de ${BE.nm(m,s)} no puede ${ch>0?'subir':'bajar'} más!`);continue}
      m.stg[k]=nv;did=true;UI.hud(s);
      await UI.pop(s,`${STN[k]} ${ch>0?'▲':'▼'}`,ch>0?'pop-up':'pop-down');
      await UI.say(`${STN[k]} de ${BE.nm(m,s)} ${ch>0?'subió':'bajó'}${Math.abs(ch)>1?' mucho':''}.`);
    }
    return did;
  },
  async heal(s,pct){
    const m=BE.act(s),h=Math.min(m.maxHp-m.hp,Math.floor(m.maxHp*pct/100));
    if(h<=0)return false;m.hp+=h;await UI.hp(s);await UI.say(`${BE.nm(m,s)} recuperó PS.`);return true;
  },
  async statusMove(s,mv,o){
    const att=BE.act(s);let did=false;
    const field=FIELD_MOVES[mv.slug];
    if(field){await BE.setField(mv.slug);return}
    if(mv.slug==='teleport'){await BE.pivot(s);return}
    if(PHAZE.has(mv.slug)){await BE.drag(o);return}
    if(AIL[mv.ail]){did=await BE.inflict(o,mv.slug==='toxic'?'tox':AIL[mv.ail],true)||did;if(!did)return}
    if(mv.st.length){const self=/user/.test(mv.tg);did=(await BE.stages(self?s:o,mv.st))||did}
    if(mv.heal>0){
      const weather=B.field?.weather?.slug;
      const pct=['synthesis','moonlight','morning-sun'].includes(mv.slug)&&weather?(weather==='sunny-day'?200/3:25):mv.heal;
      if(!await BE.heal(s,pct))await UI.say(`¡Los PS de ${BE.nm(att,s)} ya están al máximo!`);
      did=true;
    }
    if(did&&PIVOTS.has(mv.slug))await BE.pivot(s);
    if(!did)await UI.say('Pero no tuvo efecto...');
  },
  async exec(s,mv,target){
    const att=BE.act(s);
    if(!await BE.canMove(s))return;
    if(mv.slug!=='struggle')mv.pp=Math.max(0,mv.pp-1);
    if(att.item&&/^choice/.test(att.item.k)&&mv.slug!=='struggle'&&att.lock==null)att.lock=att.mv.indexOf(mv);
    await UI.say(`${BE.nm(att,s)} usó ${mv.n}.`);
    if(mv.slug==='protect'){
      const streak=att.protectStreak??0;
      att.protected=streak===0||rng()<1/3**streak;
      att.protectStreak=att.protected?streak+1:0;
      if(att.protected)await UI.attack(s,mv,s);
      await UI.say(att.protected?`¡${BE.nm(att,s)} se protegió!`:'¡La protección falló!');
      return;
    }
    let targets=BE.targets(s,mv);
    if(mv.tg==='random-opponent')targets=targets.length?[targets[Math.floor(rng()*targets.length)]]:[];
    else if(!BE.autoTarget(mv)){
      const chosen=targets.includes(target)?target:target==null||teamOf(target)!==teamOf(s)?targets.find(x=>teamOf(x)!==teamOf(s))??targets[0]:null;
      targets=chosen?[chosen]:[];
    }
    if(!targets.length){await UI.say('¡No hay objetivo!');return}
    let total=0;
    for(const o of targets)total+=await BE.applyMove(s,mv,o,targets.length);
    // Los cambios del usuario se aplican una vez, después de resolver todos los objetivos.
    if(total>0&&SELF_DROP.has(mv.slug)&&mv.st.length)await BE.stages(s,mv.st);
    if(total>0&&mv.drain>0){
      const hp=att.hp;
      att.hp=Math.min(att.maxHp,att.hp+Math.max(1,Math.floor(total*mv.drain/100)));
      if(att.hp!==hp){await UI.hp(s);await UI.say(`${BE.nm(att,s)} absorbió energía.`)}
    }
    const recoil=mv.rec?Math.floor(att.maxHp*mv.rec/100):mv.drain<0?Math.floor(total*-mv.drain/100):0;
    if(total>0&&(mv.rec||mv.drain<0)){
      att.hp=Math.max(0,att.hp-Math.max(1,recoil));
      await UI.hp(s);await UI.say(`¡${BE.nm(att,s)} sufrió daño de retroceso!`);
    }
    if(total>0&&att.hp>0&&att.item?.k==='lifeorb'){
      att.hp=Math.max(0,att.hp-Math.max(1,Math.floor(att.maxHp/10)));
      await UI.hp(s);await UI.say(`¡${BE.nm(att,s)} perdió PS por su Vidasfera!`);
    }
    for(const slot of [...targets,s])if(BE.act(slot)?.hp===0)await BE.faintNow(slot);
    if(total>0&&living(att)&&PIVOTS.has(mv.slug))await BE.pivot(s);
  },
  async applyMove(s,mv,o,count){
    const att=BE.act(s),def=BE.act(o);
    if(B.field?.terrain?.slug==='psychic-terrain'&&mv.pr>0&&teamOf(s)!==teamOf(o)&&grounded(def)){
      await UI.say(`¡El terreno protegió a ${BE.nm(def,o)}!`);return 0;
    }
    if(def.protected&&o!==s&&mv.slug!=='feint'&&!['roar','whirlwind'].includes(mv.slug)){
      await UI.say(`¡${BE.nm(def,o)} bloqueó el movimiento!`);return 0;
    }
    if(mv.slug==='feint')def.protected=false;
    if(mv.slug==='thunder-wave'&&def.types.includes('ground')||POWDER.has(mv.slug)&&def.types.includes('grass')){
      await UI.say(`¡No afecta a ${BE.nm(def,o)}!`);return 0;
    }
    if(mv.a!=null&&rng()*100>=BE.accuracy(att,def,mv)){await UI.miss(s,o);await UI.say('¡El ataque falló!');return 0}
    await UI.attack(s,mv,o);
    if(mv.c==='status'){await BE.statusMove(s,mv,o);return 0}
    const n=mv.maxH>1?BE.hits(mv):1;
    let total=0,hits=0;
    for(let h=0;h<n&&def.hp>0;h++){
      const crit=rng()<[1/16,1/8,1/2,1][Math.min(3,mv.crit)];
      const {eff,dmg}=BE.calc(att,def,mv,{crit,rnd:85+Math.floor(rng()*16),spread:count>1});
      if(eff===0){
        if(mv.t==='ground'&&def.ability==='levitate'&&!def.types.includes('flying'))await BE.announceAbility(o);
        await UI.say(`¡No afecta a ${BE.nm(def,o)}!`);return 0}
      let d=Math.min(def.hp,dmg),sash=false;
      if(d>=def.hp&&def.hp===def.maxHp&&def.item?.k==='focussash'&&!def.sashUsed){d=def.hp-1;def.sashUsed=true;sash=true}
      def.hp-=d;total+=d;hits++;
      await UI.hit(o,{eff,crit,dmg:d});
      if(sash)await UI.say(`¡${BE.nm(def,o)} resistió con su Banda Focus!`);
    }
    if(n>1)await UI.say(`¡Golpeó ${hits} veces!`);
    if(!SELF_DROP.has(mv.slug)&&mv.st.length&&(s===o||def.hp>0&&rng()*100<(mv.sc||100)))await BE.stages(o,mv.st);
    if(def.hp>0){
      if(AIL[mv.ail]&&mv.ailC>0&&rng()*100<mv.ailC)await BE.inflict(o,mv.slug==='poison-fang'?'tox':AIL[mv.ail],false);
      if(mv.flinch>0&&rng()*100<mv.flinch)def.flinch=true;
      if(PHAZE.has(mv.slug))await BE.drag(o);
    }
    return total;
  },
  async pivot(s){
    if(BE.bench(s).length&&!pending.includes(s))pending.push(s);
  },
  async drag(s){
    const options=BE.bench(s);
    if(options.length)await BE.switchTo(s,options[Math.floor(rng()*options.length)]);
    else await UI.say('¡No queda ningún sustituto!');
  },
  async faintNow(s){
    const m=BE.act(s);if(m.fainted)return;
    m.fainted=true;m.hp=0;await UI.faint(s);await UI.say(`¡${BE.nm(m,s)} se ha debilitado!`);

  },
  outcome(){
    const p=BE.alive('p').length,a=BE.alive('a').length;
    if(!p||!a)B.over=p?'p':a?'a':'draw';
    return B.over;
  },
  async endTurn(){
    const ord=BE.order(slots().filter(s=>living(BE.act(s))).map(s=>({s})));
    const weather=B.field?.weather?.slug;
    for(const {s} of ord){
      const m=BE.act(s);
      if((weather==='sandstorm'&&!m.types.some(t=>['rock','ground','steel'].includes(t)))||(weather==='hail'&&!m.types.includes('ice'))){
        m.hp=Math.max(0,m.hp-Math.max(1,Math.floor(m.maxHp/16)));
        await UI.hp(s);await UI.say(`${BE.nm(m,s)} perdió PS por el clima.`);
        if(!m.hp)await BE.faintNow(s);
      }
    }
    for(const {s} of ord){
      const m=BE.act(s);
      if(!living(m))continue;
      if(m.item?.k==='leftovers'&&m.hp<m.maxHp){m.hp=Math.min(m.maxHp,m.hp+Math.max(1,Math.floor(m.maxHp/16)));await UI.hp(s);await UI.say(`${BE.nm(m,s)} recuperó PS con sus Restos.`)}
      if(B.field?.terrain?.slug==='grassy-terrain'&&grounded(m)&&m.hp<m.maxHp)await BE.heal(s,6.25);
      let d=0,msg='';
      if(m.status==='brn'){d=Math.max(1,Math.floor(m.maxHp/8));msg='sufre quemaduras'}
      else if(m.status==='psn'){d=Math.max(1,Math.floor(m.maxHp/8));msg='sufre envenenamiento'}
      else if(m.status==='tox'){d=Math.max(1,Math.floor(m.maxHp*m.tx/16));m.tx=Math.min(15,m.tx+1);msg='sufre envenenamiento grave'}
      if(d){m.hp=Math.max(0,m.hp-d);await UI.hp(s);await UI.say(`${BE.nm(m,s)} ${msg}.`);if(m.hp<=0)await BE.faintNow(s)}
    }
    for(const [kind,effect] of Object.entries(B.field??{})){
      if(--effect.left===0){
        delete B.field[kind];
        await UI.field?.(B.field);await UI.say(`Se disipó: ${effect.label}.`);
      }
    }
    BE.outcome();
  },
  order(actions,trickRoom=false){
    return actions.map(ac=>({...ac,speed:Math.floor(BE.eff(BE.act(ac.s),'spe')),tie:rng()}))
      .sort((a,b)=>(b.pr??0)-(a.pr??0)||(trickRoom?a.speed-b.speed:b.speed-a.speed)||b.tie-a.tie);
  },
  async setField(slug,fromAbility=false){
    const [kind,label]=FIELD_MOVES[slug];
    B.field??={};
    if(B.field[kind]?.label===label){
      if(kind!=='room'){if(!fromAbility)await UI.say('Pero no tuvo efecto...');return}
      delete B.field[kind];
      await UI.field?.(B.field);await UI.say('¡Se disipó el Espacio Raro!');return;
    }
    B.field[kind]={slug,label,left:5};
    await UI.field?.(B.field);await UI.say('¡'+label+'!');
  },
  async announceAbility(s){
    const m=BE.act(s);
    m.shownAbility=ABILITY_NAMES[m.ability];
    await UI.say(`${BE.nm(m,s)} activó ${m.shownAbility}.`);
  },
  async entry(s){
    const m=BE.act(s),weather=ENTRY_WEATHER[m.ability];
    if(weather){
      await BE.announceAbility(s);await BE.setField(weather,true);
    }
    if(m.ability==='intimidate'){
      await BE.announceAbility(s);
      for(const target of activeSlots(B,BE.other(s)).filter(x=>living(BE.act(x))))await BE.stages(target,[['attack',-1]]);
    }
  },
  async start(){
    for(const {s} of BE.order(slots().filter(s=>living(BE.act(s))).map(s=>({s}))))await BE.entry(s);
  },
  async mega(s){
    const m=BE.act(s);if(!m.mega||m.megaOn||guards(s).megaUsed||m.fainted)return;
    guards(s).megaUsed=true;m.megaOn=true;
    await UI.say(`¡${BE.nm(m,s)} reacciona a su ${m.item.n}!`);
    m.name=m.mega.label;m.types=m.mega.types;const g=m.mega.st;if(g.hp&&g.hp!==m.maxHp){m.hp=Math.ceil(m.hp*g.hp/m.maxHp);m.maxHp=g.hp;m.st.hp=g.hp;}Object.assign(m.st,{atk:g.atk,def:g.def,spa:g.spa,spd:g.spd,spe:g.spe});
    await UI.megaAnim(s,m);await UI.say(`¡${BE.nm(m,s)} ha megaevolucionado!`);
  },
  async switchTo(s,i){
    const old=BE.act(s);
    if(living(old)){await UI.say(`${BE.nm(old,s)} se retiró.`);await UI.leave(s)}
    if(old)Object.assign(old,{stg:zeroStages(),protected:false,protectStreak:0,tx:1,flinch:false,lock:null});
    guards(s)[s.length===1?'i':'j']=i;const m=BE.act(s);
    UI.switchIn(s,m);
    await UI.say(B.labels?`${B.labels[teamOf(s)]} envió a ${m.name}.`:teamOf(s)==='p'?`¡Adelante, ${m.name}!`:`${BE.tn()} envió a ${m.name}.`);
    await UI.enter(s);await BE.entry(s);
  },
  async advance(){
    while(queue.length&&!B.over&&!pending.length){
      const it=queue.shift();
      if(BE.act(it.s)!==it.mon||!living(it.mon))continue;
      if(it.mv.slug!=='protect')it.mon.protectStreak=0;
      await BE.exec(it.s,it.mv,it.target);
      BE.outcome();
    }
    if(B.over){pending=[];queue=[];return}
    if(pending.length)return;
    await BE.endTurn();
    if(B.over)return;
    pending=['p','a'].flatMap(side=>activeSlots(B,side).filter(s=>!living(BE.act(s))).slice(0,BE.bench(side).length));
  },
  async replace(pa,aa){
    if(B.busy||B.over||!pending.length||!BE.valid('p',pa,true)||!BE.valid('a',aa,true))return false;
    B.busy=true;
    try{
      const resume=B.resumeTurn;
      for(const {slot,i} of [...pa,...aa])await BE.switchTo(slot,i);
      pending=[];
      B.resumeTurn=false;
      if(resume){await BE.advance();B.resumeTurn=pending.some(s=>living(BE.act(s)))}
      return true;
    }finally{B.busy=false}
  },
  async turn(pa,aa){
    const normalize=(side,ac)=>Array.isArray(ac)?ac:[{...ac,slot:side}];
    pa=normalize('p',pa);aa=normalize('a',aa);
    if(B.busy||B.over||pending.length||!BE.valid('p',pa)||!BE.valid('a',aa))return false;
    B.busy=true;
    try{
      B.turn++;
      await UI.turn?.(B.turn);
      for(const s of slots()){
        const mon=BE.act(s);
        if(mon){mon.flinch=false;mon.protected=false}
      }
      const actions=[...pa,...aa].map(({slot:s,t,i,mega,target})=>({s,t,i,mega,target,mon:BE.act(s)}));
      for(const {s,i} of BE.order(actions.filter(ac=>ac.t==='switch')))await BE.switchTo(s,i);
      const moves=actions.filter(ac=>ac.t==='move');
      for(const {s,mega} of BE.order(moves))if(mega)await BE.mega(s);
      queue=BE.order(moves.map(ac=>({...ac,mv:BE.moveOf(ac.s,ac.i),pr:BE.moveOf(ac.s,ac.i).pr})),!!B.field?.room);
      await BE.advance();
      B.resumeTurn=pending.some(s=>living(BE.act(s)));
      return true;
    }finally{B.busy=false}
  }
};
return BE;
}

function battleRecorder(B,events,switched){
  const active=s=>B[teamOf(s)].team[activeIndex(B,s)];
  const record=type=>(...args)=>{events.push([type,...args])};
  return {
    say:record('say'),turn:record('turn'),field:field=>record('field')(structuredClone(field)),
    hud:s=>record('hud')(s,active(s).status,{...active(s).stg}),pop:record('pop'),
    attack:(s,{slug,t,c},target)=>record('attack')(s,{slug,t,c},target),miss:record('miss'),
    hit:(s,hit)=>record('hit')(s,active(s).hp,{...hit,maxHp:active(s).maxHp}),
    hp:s=>record('hp')(s,active(s).hp,active(s).maxHp),
    faint:record('faint'),leave:record('leave'),enter:record('enter'),
    switchIn:s=>{switched?.(s);record('switchIn')(s,activeIndex(B,s),structuredClone(active(s)))},
    megaAnim:s=>record('megaAnim')(s,structuredClone(active(s)))
  };
}

const EXCL=new Set(['hyper-beam','giga-impact','blast-burn','frenzy-plant','hydro-cannon','rock-wrecker','roar-of-time','prismatic-laser','eternabeam','meteor-assault','solar-beam','solar-blade','sky-attack','skull-bash','razor-wind','fly','dig','dive','bounce','phantom-force','shadow-force','freeze-shock','ice-burn','focus-punch','explosion','self-destruct','misty-explosion','final-gambit','mind-blown','steel-beam','metronome','sleep-talk','mirror-move','me-first','copycat','assist','struggle','counter','mirror-coat','metal-burst','bide','fake-out','last-resort','dream-eater','synchronoise','spit-up','future-sight','doom-desire','sucker-punch','thunder-cage','belch','poltergeist','steel-roller','ice-spinner','baton-pass','chilly-reception','shed-tail']);
const STATUS_OK=new Set([...Object.keys(FIELD_MOVES),'parting-shot','teleport','roar','whirlwind','protect','thunder-wave','glare','stun-spore','toxic','poison-powder','will-o-wisp','sleep-powder','spore','hypnosis','sing','lovely-kiss','swords-dance','dragon-dance','nasty-plot','calm-mind','bulk-up','agility','iron-defense','amnesia','recover','roost','soft-boiled','slack-off','synthesis','moonlight','morning-sun','shell-smash','quiver-dance','work-up','growl','leer','screech','tail-whip','charm','sand-attack','flash']);
const COMP=[['lifeorb','Vidasfera'],['leftovers','Restos'],['focussash','Banda Focus'],['assaultvest','Chaleco Asalto'],['choiceband','Cinta Elegida'],['choicespecs','Gafas Elegidas'],['choicescarf','Pañuelo Elegido'],['expertbelt','Cinturón Experto'],['muscleband','Cinta Fuerte'],['wiseglasses','Gafas Sabias']];
const TYPE_ITEMS={normal:'Pañuelo Seda',fire:'Carbón',water:'Agua Mística',electric:'Imán',grass:'Semilla Milagro',ice:'Antiderretir',fighting:'Cinturón Negro',poison:'Flecha Venenosa',ground:'Arena Fina',flying:'Pico Afilado',psychic:'Cuchara Torcida',bug:'Polvo Plata',rock:'Piedra Dura',ghost:'Hechizo',dragon:'Colmillo Dragón',dark:'Gafas de Sol',steel:'Revest. Metálico',fairy:'Polvo Hada'};
const MEGA_IDS=new Set([3,6,9,15,18,26,36,65,71,80,94,115,121,127,130,142,149,150,154,160,181,208,212,214,227,229,248,254,257,260,282,302,303,306,308,310,319,323,334,354,358,359,362,373,376,380,381,384,398,428,445,448,460,475,478,485,491,500,530,531,545,560,604,609,623,652,655,658,668,670,687,689,691,701,718,719,740,768,780,807,870,952,970,978,998]);

const battleBase=d=>Object.fromEntries(d.stats.map(x=>[x.stat.name,x.base_stat]));
const battleStat=(b,L,hp)=>Math.floor((2*b+31+21)*L/100)+(hp?L+10:5);
function battleStats(d,L){
  const g=battleBase(d);
  return{hp:battleStat(g.hp,L,1),atk:battleStat(g.attack,L),def:battleStat(g.defense,L),
    spa:battleStat(g['special-attack'],L),spd:battleStat(g['special-defense'],L),spe:battleStat(g.speed,L)};
}
function battleMove(slug,n,r){
  const mt=r.meta||{};
  return{slug,n,t:r.type.name,c:r.damage_class.name,p:r.power||0,a:r.accuracy,pp:r.pp||5,pr:r.priority||0,
    ail:mt.ailment?mt.ailment.name:'none',ailC:mt.ailment_chance||0,crit:mt.crit_rate||0,drain:mt.drain||0,heal:mt.healing||0,flinch:mt.flinch_chance||0,
    minH:mt.min_hits||1,maxH:mt.max_hits||1,sc:mt.stat_chance||0,st:(r.stat_changes||[]).map(x=>[x.stat.name,x.change]),tg:r.target?r.target.name:'selected-pokemon',
    desc:(r.flavor_text_entries?.find(x=>x.language.name==='es')?.flavor_text||
      r.effect_entries?.find(x=>x.language.name==='en')?.short_effect||'').replace(/\s+/g,' ')};
}
function battleItem(k,stoneLabel){
  if(!k)return null;
  if(k.startsWith('type:')){const t=k.slice(5);return{k,kind:'type',t,n:TYPE_ITEMS[t]||'Objeto'}}
  if(k.startsWith('mega:')){const form=k.slice(5);return{k,kind:'stone',form,n:stoneLabel(form)}}
  const c=COMP.find(x=>x[0]===k);return c?{k,kind:'comp',n:c[1]}:null;
}
function battleMega(d,form,label,key,lv){
  return{form,id:d.id,label,key,types:d.types.map(t=>t.type.name),st:battleStats(d,lv)};
}
function battleMon(id,key,name,types,d,moves,item,mega,lv){
  const st=battleStats(d,lv),mv=moves.map(m=>({...m,max:m.pp}));
  return{id,key,name,lv,types,st,maxHp:st.hp,hp:st.hp,mv,status:null,sl:0,tx:1,stg:zeroStages(),fainted:false,flinch:false,item,mega,ability:d.abilities?.find(x=>x.slot===1&&!x.is_hidden)?.ability.name};
}

if(typeof module!=='undefined')module.exports={createBattleEngine,battleRecorder,battleRandom,activeSlots,activeIndex,teamOf,battleMove,battleItem,battleMon,battleMega,COMP,TYPE_ITEMS,EXCL,STATUS_OK,MEGA_IDS};
