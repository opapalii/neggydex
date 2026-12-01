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
const STRUGGLE={slug:'struggle',n:'Forcejeo',t:'normal',c:'physical',p:50,a:null,pp:1,pr:0,nt:1,rec:25,ail:'none',ailC:0,crit:0,drain:0,heal:0,flinch:0,minH:1,maxH:1,sc:0,st:[],tg:'selected-pokemon'};

function createBattleEngine(B,UI,replacement){
const BE={
  other:s=>s==='p'?'a':'p',
  tn:()=>B.labels?.a??(B.trainer?B.trainer.cls+' '+B.trainer.name:'El entrenador rival'),
  act:s=>B[s].team[B[s].i],
  nm:(m,s)=>B.labels?m.name+' de '+B.labels[s]:s==='a'?m.name+' rival':m.name,
  stg:v=>v>=0?(2+v)/2:2/(2-v),
  eff(m,k,ignoreStage=false){
    let v=m.st[k]*(ignoreStage?1:BE.stg(m.stg[k]));
    const item=m.item?.k;
    if(k==='spe'&&m.status==='par')v*=.25;
    if(k==='spe'&&item==='choicescarf')v*=1.5;
    if(k==='spd'&&item==='assaultvest')v*=1.5;
    return v;
  },
  canSelect(m,i){return m.mv[i]?.pp>0&&(m.lock==null||m.lock===i)},
  accuracy(att,def,mv){
    if(mv.a==null)return 100;
    const evasion=mv.tg==='user'?0:def.stg.eva??0;
    const stage=Math.max(-6,Math.min(6,(att.stg.acc??0)-evasion));
    return Math.min(100,mv.a*(3+Math.max(0,stage))/(3+Math.max(0,-stage)));
  },
  moveOf:(s,i)=>i<0?{...STRUGGLE}:BE.act(s).mv[i],
  alive:s=>B[s].team.map((m,i)=>m.fainted?-1:i).filter(i=>i>=0),
  hpPct:s=>B[s].team.reduce((x,m)=>x+m.hp/m.maxHp,0)/B[s].team.length,
  /* Mismo cálculo que la calculadora: baseDamage · STAB · efectividad · crítico · quemadura · variación 85-100 */
  calc(att,def,mv,o={}){
    const ph=mv.c==='physical',attack=ph?'atk':'spa',defense=ph?'def':'spd';
    const base=baseDamage(att.lv,mv.p,BE.eff(att,attack,o.crit&&att.stg[attack]<0),BE.eff(def,defense,o.crit&&def.stg[defense]>0));
    const eff=mv.nt?1:typeEff(mv.t,def.types),stab=!mv.nt&&att.types.includes(mv.t)?1.5:1;
    const it=att.item||{},ik=it.k;let im=1;if(ik==='lifeorb')im=1.3;else if(ik==='choiceband'&&ph)im=1.5;else if(ik==='choicespecs'&&!ph)im=1.5;else if(ik==='muscleband'&&ph)im=1.1;else if(ik==='wiseglasses'&&!ph)im=1.1;else if(ik==='expertbelt'&&eff>1)im=1.2;else if(it.kind==='type'&&it.t===mv.t)im=1.2;
    const mult=stab*eff*im*(o.crit?1.5:1)*(att.status==='brn'&&ph?.5:1);
    return {eff,dmg:eff===0?0:Math.max(1,rollDamage(base,o.rnd||100,mult))};
  },
  hits(mv){if(mv.minH===mv.maxH)return mv.minH;if(mv.minH===2&&mv.maxH===5){const r=Math.random();return r<.375?2:r<.75?3:r<.875?4:5}return mv.minH+Math.floor(Math.random()*(mv.maxH-mv.minH+1))},

  async canMove(s){
    const m=BE.act(s),n=BE.nm(m,s);
    if(m.flinch){m.flinch=false;await UI.say(`${n} no pudo moverse por el retroceso.`);return false}
    if(m.status==='slp'){
      if(--m.sl>0){await UI.pop(s,'Zzz','st-slp');await UI.say(`${n} está profundamente dormido.`);return false}
      m.status=null;UI.hud(s);await UI.say(`¡${n} se despertó!`);
    }
    if(m.status==='frz'){
      if(Math.random()<.2){m.status=null;UI.hud(s);await UI.say(`¡${n} se descongeló!`)}
      else{await UI.say(`${n} está congelado y no puede moverse.`);return false}
    }
    if(m.status==='par'&&Math.random()<.25){await UI.pop(s,'PAR','st-par');await UI.say(`${n} está paralizado y no puede moverse.`);return false}
    return true;
  },
  async inflict(s,st,loud){
    const m=BE.act(s),imm={brn:['fire'],par:['electric'],psn:['poison','steel'],tox:['poison','steel'],frz:['ice'],slp:[]}[st];
    if(m.status||m.hp<=0||imm.some(t=>m.types.includes(t))){if(loud)await UI.say(m.status?`¡${BE.nm(m,s)} ya tiene un estado alterado!`:`¡No afecta a ${BE.nm(m,s)}!`);return false}
    m.status=st;m.sl=st==='slp'?1+Math.floor(Math.random()*3):0;m.tx=1;UI.hud(s);
    await UI.pop(s,STL[st],'st-'+st);await UI.say(`${BE.nm(m,s)} ${STM[st]}.`);return true;
  },
  async stages(s,list){
    const m=BE.act(s);let did=false;
    for(const [stat,ch] of list){
      const k=STK[stat];if(!k)continue;
      const nv=Math.max(-6,Math.min(6,(m.stg[k]??0)+ch));
      if(nv===m.stg[k]){await UI.say(`¡${STN[k]} de ${BE.nm(m,s)} no puede ${ch>0?'subir':'bajar'} más!`);continue}
      m.stg[k]=nv;did=true;
      await UI.pop(s,`${STN[k]} ${ch>0?'▲':'▼'}`,ch>0?'pop-up':'pop-down');
      await UI.say(`${STN[k]} de ${BE.nm(m,s)} ${ch>0?'subió':'bajó'}${Math.abs(ch)>1?' mucho':''}.`);
    }
    return did;
  },
  async heal(s,pct){
    const m=BE.act(s),h=Math.min(m.maxHp-m.hp,Math.floor(m.maxHp*pct/100));
    if(h<=0)return false;m.hp+=h;await UI.hp(s);await UI.say(`${BE.nm(m,s)} recuperó PS.`);return true;
  },
  async statusMove(s,mv){
    const att=BE.act(s),o=BE.other(s);let did=false;
    if(AIL[mv.ail]){did=await BE.inflict(o,mv.slug==='toxic'?'tox':AIL[mv.ail],true)||did;if(!did)return}
    if(mv.st.length){const self=/user/.test(mv.tg);did=(await BE.stages(self?s:o,mv.st))||did}
    if(mv.heal>0){const r=await BE.heal(s,mv.heal);if(!r)await UI.say(`¡Los PS de ${BE.nm(att,s)} ya están al máximo!`);did=true}
    if(!did)await UI.say('Pero no tuvo efecto...');
  },
  async exec(s,mv){
    const att=BE.act(s),o=BE.other(s),def=BE.act(o);
    if(!await BE.canMove(s))return;
    if(mv.slug!=='struggle')mv.pp=Math.max(0,mv.pp-1);
    if(att.item&&/^choice/.test(att.item.k)&&mv.slug!=='struggle'&&att.lock==null)att.lock=att.mv.indexOf(mv);
    await UI.say(`${BE.nm(att,s)} usó ${mv.n}.`);
    if(mv.slug==='protect'){
      const streak=att.protectStreak??0;
      att.protected=streak===0||Math.random()<1/3**streak;
      att.protectStreak=att.protected?streak+1:0;
      await UI.say(att.protected?`¡${BE.nm(att,s)} se protegió!`:'¡La protección falló!');
      return;
    }
    if(def.protected&&mv.tg!=='user'&&mv.slug!=='struggle'&&mv.slug!=='feint'){
      await UI.say(`¡${BE.nm(def,o)} bloqueó el movimiento!`);
      return;
    }
    if(mv.slug==='feint')def.protected=false;
    if(mv.slug==='thunder-wave'&&def.types.includes('ground')){
      await UI.say(`¡No afecta a ${BE.nm(def,o)}!`);
      return;
    }
    if(mv.a!=null&&Math.random()*100>=BE.accuracy(att,def,mv)){await UI.miss(s);await UI.say('¡El ataque falló!');return}
    await UI.attack(s,mv);
    if(mv.c==='status'){await BE.statusMove(s,mv);return}
    const n=mv.maxH>1?BE.hits(mv):1;let tot=0,cnt=0;
    for(let h=0;h<n&&def.hp>0;h++){
      const crit=Math.random()<[1/16,1/8,1/2,1][Math.min(3,mv.crit)];
      const r=BE.calc(att,def,mv,{crit,rnd:85+Math.floor(Math.random()*16)});
      if(r.eff===0){await UI.say(`¡No afecta a ${BE.nm(def,o)}!`);return}
      let d=Math.min(def.hp,r.dmg),sash=false;
      if(d>=def.hp&&def.hp===def.maxHp&&def.item&&def.item.k==='focussash'&&!def.sashUsed){d=def.hp-1;def.sashUsed=true;sash=true}
      def.hp-=d;tot+=d;cnt++;
      await UI.hit(o,{eff:r.eff,crit,dmg:d});
      if(sash)await UI.say(`¡${BE.nm(def,o)} resistió con su Banda Focus!`);
    }
    if(n>1)await UI.say(`¡Golpeó ${cnt} veces!`);
    if(tot>0&&mv.drain>0){att.hp=Math.min(att.maxHp,att.hp+Math.max(1,Math.floor(tot*mv.drain/100)));await UI.hp(s);await UI.say(`${BE.nm(att,s)} absorbió energía.`)}
    let rec=0;
    if(tot>0&&mv.drain<0)rec=Math.max(1,Math.floor(tot*-mv.drain/100));
    if(mv.rec)rec=Math.max(1,Math.floor(att.maxHp*mv.rec/100));
    if(rec){att.hp=Math.max(0,att.hp-rec);await UI.hp(s);await UI.say(`¡${BE.nm(att,s)} sufrió daño de retroceso!`)}
    if(tot>0&&att.hp>0&&att.item&&att.item.k==='lifeorb'){att.hp=Math.max(0,att.hp-Math.max(1,Math.floor(att.maxHp/10)));await UI.hp(s);await UI.say(`¡${BE.nm(att,s)} perdió PS por su Vidasfera!`)}
    if(def.hp>0){
      if(AIL[mv.ail]&&mv.ailC>0&&Math.random()*100<mv.ailC)await BE.inflict(o,mv.slug==='poison-fang'?'tox':AIL[mv.ail],false);
      if(mv.st.length&&def.hp>0){
        const self=SELF_DROP.has(mv.slug)||mv.tg==='user';
        if(self||Math.random()*100<(mv.sc||100))await BE.stages(self?s:o,mv.st);
      }
      if(mv.flinch>0&&Math.random()*100<mv.flinch)def.flinch=true;
    }else await BE.faintNow(o);
    if(att.hp<=0)await BE.faintNow(s);
  },
  async faintNow(s){
    const m=BE.act(s);if(m.fainted)return;
    m.fainted=true;m.hp=0;await UI.faint(s);await UI.say(`¡${BE.nm(m,s)} se ha debilitado!`);
    if(!BE.alive('p').length)B.over='a';else if(!BE.alive('a').length)B.over='p';
  },
  async endTurn(){
    const ord=['p','a'].sort((x,y)=>BE.eff(BE.act(y),'spe')-BE.eff(BE.act(x),'spe'));
    for(const s of ord){
      const m=BE.act(s);if(m.fainted||m.hp<=0||B.over)continue;
      if(m.item&&m.item.k==='leftovers'&&m.hp<m.maxHp){m.hp=Math.min(m.maxHp,m.hp+Math.max(1,Math.floor(m.maxHp/16)));await UI.hp(s);await UI.say(`${BE.nm(m,s)} recuperó PS con sus Restos.`)}
      let d=0,msg='';
      if(m.status==='brn'){d=Math.max(1,Math.floor(m.maxHp/8));msg='sufre quemaduras'}
      else if(m.status==='psn'){d=Math.max(1,Math.floor(m.maxHp/8));msg='sufre envenenamiento'}
      else if(m.status==='tox'){d=Math.max(1,Math.floor(m.maxHp*m.tx/16));m.tx=Math.min(15,m.tx+1);msg='sufre envenenamiento grave'}
      if(d){m.hp=Math.max(0,m.hp-d);await UI.hp(s);await UI.say(`${BE.nm(m,s)} ${msg}.`);if(m.hp<=0)await BE.faintNow(s)}
    }
  },
  async mega(s){
    const m=BE.act(s);if(!m.mega||m.megaOn||B[s].megaUsed||m.fainted)return;
    B[s].megaUsed=true;m.megaOn=true;
    await UI.say(`¡${BE.nm(m,s)} reacciona a su ${m.item.n}!`);
    m.name=m.mega.label;m.types=m.mega.types;const g=m.mega.st;if(g.hp&&g.hp!==m.maxHp){m.hp=Math.ceil(m.hp*g.hp/m.maxHp);m.maxHp=g.hp;m.st.hp=g.hp;UI.shown[s]=m.hp}Object.assign(m.st,{atk:g.atk,def:g.def,spa:g.spa,spd:g.spd,spe:g.spe});
    await UI.megaAnim(s,m);await UI.say(`¡${BE.nm(m,s)} ha megaevolucionado!`);
  },
  async switchTo(s,i,forced){
    const old=BE.act(s);
    if(!forced&&!old.fainted){await UI.say(B.labels?`${B.labels[s]} retiró a ${old.name}.`:s==='p'?`¡Vuelve, ${old.name}!`:`${BE.tn()} retiró a ${old.name}.`);await UI.leave(s)}
    old.stg=zeroStages();old.protected=false;old.protectStreak=0;old.tx=1;old.flinch=false;old.lock=null;
    B[s].i=i;const m=BE.act(s);
    UI.switchIn(s,m);
    await UI.say(B.labels?`${B.labels[s]} envió a ${m.name}.`:s==='p'?`¡Adelante, ${m.name}!`:`${BE.tn()} envió a ${m.name}.`);
    await UI.enter(s);
  },
  async replacements(){
    if(B.over)return;
    for(const s of ['p','a']){
      if(!BE.act(s).fainted)continue;
      const opts=BE.alive(s);
      const i=await replacement(s,opts);
      await BE.switchTo(s,i,true);
    }
  },
  async turn(pa,aa){
    B.turn++;
    for(const s of ['p','a']){
      const mon=BE.act(s);
      mon.flinch=false;
      mon.protected=false;
    }
    for(const [s,ac] of [['p',pa],['a',aa]])if(ac.t==='switch')await BE.switchTo(s,ac.i);
    for(const [s,ac] of [['p',pa],['a',aa]])if(ac.t==='move'&&ac.mega)await BE.mega(s);
    const q=[['p',pa],['a',aa]].filter(x=>x[1].t==='move').map(([s,ac])=>({s,mv:BE.moveOf(s,ac.i)}));
    q.sort((x,y)=>(y.mv.pr-x.mv.pr)||(BE.eff(BE.act(y.s),'spe')-BE.eff(BE.act(x.s),'spe'))||(Math.random()<.5?-1:1));
    for(const it of q){
      if(B.over)return;
      if(BE.act(it.s).fainted)continue;
      const mon=BE.act(it.s);
      if(it.mv.slug!=='protect')mon.protectStreak=0;
      await BE.exec(it.s,it.mv);
      if(it.mv.slug==='protect'&&!mon.protected)mon.protectStreak=0;
    }
    if(B.over)return;
    await BE.endTurn();
    if(B.over)return;
    await BE.replacements();
  }
};
return BE;
}

if(typeof module!=='undefined')module.exports={createBattleEngine};
