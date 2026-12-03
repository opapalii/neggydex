import {formats,simulator,moveInfo,importRoster,exportRoster,validateRoster,CompetitiveMatch} from '../online/competitive.mjs?v=14';

const formatOptions=()=>Object.entries(formats).map(([id,f])=>`<option value="${id}">${f.name}</option>`).join('');
const label=p=>p.details.split(', ')[0];
const unavailable=p=>!p||p.condition.endsWith('fnt')||p.commanding;
const targetsFor=(target,index,active,opponents)=>{
  if(active.length===1)return [];
  const foes=opponents.flatMap((p,i)=>p&&!p.fainted?[i+1]:[]);
  const allies=active.flatMap((p,i)=>!unavailable(p)&&i!==index?[-i-1]:[]);
  if(target==='adjacentFoe')return foes;
  if(target==='normal'||target==='any')return [...foes,...allies];
  if(target==='adjacentAlly')return allies;
  if(target==='adjacentAllyOrSelf')return [-index-1,...allies];
  return [];
};
const reserves=(req,picked,index)=>req.side.pokemon.flatMap((p,i)=>!p.active&&
  (req.side.pokemon[index]?.reviving?p.condition.endsWith('fnt'):!unavailable(p))&&!picked.includes(i+1)?[i+1]:[]);
const typed=(tag,text,parent)=>{
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
};
function button(text,parent,action,className='bm'){
  const b=typed('button',text,parent);b.className=className;b.onclick=action;return b;
}
const teamButton=(name,id,parent,action)=>{
  const b=button('',parent,action,'sw'),img=document.createElement('img');
  if(id){img.src=mini(id);img.alt='';b.append(img)}
  typed('span',name,b);return b;
};
const clearMarks=()=>{
  $('ar').querySelectorAll('[data-choosing],.target-marker').forEach(el=>{
    if(el.matches('button'))el.remove();
    else el.removeAttribute('data-choosing');
  });
};

export function rosterForBattle(format,team){
  return team.filter(s=>s&&(s.mv?.length||formats[format])).map(s=>{
    const {mv,...data}=s;
    return formats[format]?{...data,moves:mv.map(m=>m.slug)}:{id:s.id,item:s.item,moves:mv.map(m=>m.slug)};
  });
}

export async function chooseCompetitive(match){
  const sim=await simulator(),request=match.request,control=$('bt-ctl');
  if(!request||request.wait)return {t:'abort'};
  return new Promise(resolve=>{
    let picks=[],choices=[],switches=[],mechanic='',phase=0;
    const finish=(t,choice)=>{$('bt-choice-error').textContent='';clearMarks();UI.pick({t,choice})};
    UI._res=value=>{clearMarks();resolve(value)};
    const reset=()=>{picks=[];choices=[];switches=[];mechanic='';phase=0;render()};
    const submit=(choice,index)=>{
      choices.push(choice);
      if(choice.startsWith('switch '))switches.push(Number(choice.slice(7)));
      mechanic='';phase=index+1;render();
    };
    const resign=()=>button('🏳️ Rendirse',control,()=>{if(confirm('¿Rendirte?'))finish('resign')},'lnk');
    function preview(){
      const count=request.maxChosenTeamSize??request.side.pokemon.length;
      $('b-turn').textContent='Vista previa';
      $('bt-feed').textContent=`Elige ${count} Pokémon en orden. Los primeros ${match.state.format==='doubles'?2:1} salen al campo.`;
      const grid=typed('div','',control);grid.className='competitive-preview';
      const own=typed('section','',grid),foe=typed('section','',grid);
      typed('h3','Tu equipo',own);typed('h3','Equipo rival',foe);
      const ownList=typed('div','',own),foeList=typed('div','',foe);
      ownList.className=foeList.className='competitive-roster';
      for(const [i,p] of request.side.pokemon.entries()){
        const rank=picks.indexOf(i+1);
        const b=teamButton((rank===-1?'':(rank+1)+'. ')+label(p),sim.Dex.species.get(label(p)).num,ownList,()=>{
          picks=rank===-1?[...picks,i+1]:picks.filter(x=>x!==i+1);render();
        });
        b.setAttribute('aria-pressed',String(rank!==-1));b.disabled=rank===-1&&picks.length>=count;
      }
      for(const p of B.a.preview??[]){
        const node=typed('span','',foeList),img=document.createElement('img');
        img.src=mini(p.id);img.alt='';node.append(img);typed('span',p.name,node);
      }
      button('Confirmar equipo',control,()=>finish('competitive','team '+picks.join('')),'btn').disabled=picks.length!==count;
      resign();
    }
    function selectTargets(move,index,number){
      const ids=targetsFor(move.target,index,request.side.pokemon.filter(p=>p.active),B.a.team);
      const send=target=>submit('move '+number+(target?' '+target:'')+(mechanic?' '+mechanic:''),index);
      if(ids.length<2){send(ids[0]);return}
      $('bt-feed').textContent='Elige objetivo para '+move.move+'.';
      control.replaceChildren();
      const grid=typed('div','',control);grid.className='swg';
      for(const target of ids){
        const s=(target>0?'a':'p')+(Math.abs(target)===2?'2':'');
        const mon=BE.act(s);
        const text=(mon?.name??'Puesto '+Math.abs(target))+(target>0?' · Rival':' · Aliado');
        const act=()=>send(target);
        teamButton(text,mon?.id,grid,act);
        UI.wr(s).dataset.choosing='target';
        const marker=button('Elegir '+text,$('ar'),act,'target-marker');
        marker.dataset.slot=s;
      }
      button('← Movimientos',control,render,'lnk');
    }
    function switchesMenu(index,forced){
      clearMarks();control.replaceChildren();
      $('bt-feed').textContent='Elige un sustituto para '+label(request.side.pokemon[index])+'.';
      const grid=typed('div','',control);grid.className='swg';
      const available=reserves(request,switches,index);
      for(const i of available){
        const mon=request.side.pokemon[i-1];
        teamButton(label(mon)+' · '+mon.condition,sim.Dex.species.get(label(mon)).num,grid,()=>submit('switch '+i,index));
      }
      if(forced&&available.length<request.forceSwitch.slice(index).filter(Boolean).length){
        button('Dejar puesto libre',control,()=>submit('pass',index),'btn alt');
      }
      if(!forced)button('← Movimientos',control,render,'lnk');
      if(choices.some(c=>c!=='pass'))button('Rehacer selección',control,reset,'lnk');
      resign();
    }
    function render(){
      clearMarks();control.replaceChildren();
      if(request.teamPreview){preview();return}
      const actions=request.forceSwitch??request.active;
      while(phase<actions.length&&(!actions[phase]||!request.forceSwitch&&unavailable(request.side.pokemon[phase]))){
        choices.push('pass');phase++;
      }
      if(phase===actions.length){finish('competitive',choices.join(', '));return}
      const index=phase,s=index?'p2':'p';
      if(BE.act(s))UI.wr(s).dataset.choosing='active';
      if(request.forceSwitch){switchesMenu(index,true);return}
      const active=actions[index];
      $('bt-feed').textContent='¿Qué hará '+label(request.side.pokemon[index])+'?';
      if(reserves(request,switches,index).length&&!active.trapped)button('Cambiar Pokémon',control,()=>switchesMenu(index,false));
      const can=active.canMegaEvo&&!choices.some(c=>c.endsWith(' mega'))?'mega':
        active.canTerastallize&&!choices.some(c=>c.endsWith(' terastallize'))?'terastallize':
        active.canZMove?.some(Boolean)&&!choices.some(c=>c.endsWith(' zmove'))?'zmove':'';
      if(can){
        const b=button(can==='mega'?'Megaevolucionar':can==='zmove'?'Movimiento Z':'Teracristalizar · '+active.canTerastallize,control,()=>{
          mechanic=mechanic?'':can;render();
        },'megab');
        b.setAttribute('aria-pressed',String(mechanic===can));
        b.classList.toggle('on',mechanic===can);
      }
      const grid=typed('div','',control);grid.className='mvg competitive-moves';
      const descriptions=[];
      for(const [i,m] of active.moves.entries()){
        const z=mechanic==='zmove'&&active.canZMove?.[i];
        const move=moveInfo(sim.Dex,z?.move??m.id);
        const b=button('',grid,()=>selectTargets(z?{...m,...z}:m,index,i+1),'mc');
        b.style.setProperty('--t',tc(move.t));
        b.disabled=mechanic==='zmove'?!z:!!m.disabled;
        typed('strong',move.n,b);
        typed('small',tn(move.t)+' · '+(CAT[move.c]||move.c),b);
        typed('span',`Pot. ${move.p||'—'} · Prec. ${move.a??'—'} · PP ${m.pp??'—'}/${m.maxpp??'—'}`,b).className='mm';
        if(move.desc){b.title=move.desc;descriptions.push(move.n+' · '+move.desc)}
      }
      if(descriptions.length){
        const detail=typed('details','',control);detail.className='battle-move-help';
        typed('summary','Descripción de movimientos',detail);
        for(const description of descriptions)typed('p',description,detail);
      }
      if(choices.some(c=>c!=='pass'))button('Rehacer selección',control,reset,'lnk');
      resign();
    }
    render();
  });
}

const practice=[
  {id:6,moves:['heatwave','airslash','protect','solarbeam'],item:'Charcoal',evs:{spa:252,spe:252}},
  {id:25,moves:['thunderbolt','fakeout','protect','voltswitch'],item:'Light Ball',evs:{spa:252,spe:252}},
  {id:130,moves:['waterfall','icefang','protect','taunt'],item:'Sitrus Berry',evs:{atk:252,spe:252}},
  {id:3,moves:['gigadrain','sludgebomb','protect','synthesis'],item:'Black Sludge',evs:{hp:252,spa:252}},
  {id:149,moves:['dragonclaw','extremespeed','protect','tailwind'],item:'Lum Berry',evs:{atk:252,spe:252}},
  {id:59,moves:['flareblitz','extremespeed','protect','willowisp'],item:'Safety Goggles',evs:{hp:252,atk:252}}
];

function aiChoice(sim,match,diff){
  const {request,state}=match.snapshot('a'),sample=items=>items[Math.floor(battleRandom()*items.length)];
  if(request.teamPreview){
    const deck=request.side.pokemon.map((mon,i)=>{
      const types=sim.Dex.species.get(label(mon)).types.map(t=>t.toLowerCase());
      const score=state.p.preview.reduce((sum,p)=>{
        const typesP=sim.Dex.species.get(p.name).types.map(t=>t.toLowerCase());
        return sum+Math.max(...types.map(t=>typeEff(t,typesP)))-Math.max(...typesP.map(t=>typeEff(t,types)));
      },0);
      return {i:i+1,score:(diff==='easy'?0:score)+battleRandom()};
    });
    deck.sort((a,b)=>b.score-a.score);
    return 'team '+deck.slice(0,request.maxChosenTeamSize??deck.length).map(x=>x.i).join('');
  }
  const picked=[];
  let tera=false;
  const bench=index=>reserves(request,picked,index);
  if(request.forceSwitch)return request.forceSwitch.map((force,index)=>{
    if(!force||!bench(index).length)return 'pass';
    const options=bench(index),i=diff==='easy'?sample(options):options.sort((a,b)=>
      parseInt(request.side.pokemon[b-1].condition)-parseInt(request.side.pokemon[a-1].condition))[0];
    picked.push(i);return 'switch '+i;
  }).join(', ');
  return request.active.map((active,index)=>{
    const mon=request.side.pokemon[index];
    if(!active||unavailable(mon))return 'pass';
    const foe=state.p.team.find(p=>p&&!p.fainted);
    if(diff==='hard'&&foe&&!active.trapped&&bench(index).length&&battleRandom()<.3){
      const weak=types=>Math.max(...foe.types.map(t=>typeEff(t,types)));
      const current=sim.Dex.species.get(label(mon)).types.map(t=>t.toLowerCase());
      const replacement=bench(index).map(i=>({i,score:weak(sim.Dex.species.get(label(request.side.pokemon[i-1])).types.map(t=>t.toLowerCase()))}))
        .sort((a,b)=>a.score-b.score)[0];
      if(replacement.score<weak(current)&&weak(current)>=2){picked.push(replacement.i);return 'switch '+replacement.i}
    }
    const options=[];
    for(const [i,m] of active.moves.entries()){
      if(m.disabled)continue;
      const move=sim.Dex.moves.get(m.id),ids=targetsFor(m.target,index,request.side.pokemon.filter(p=>p.active),state.p.team);
      for(const target of ids.length?ids:[0]){
        const victim=target>0?state.p.team[target-1]:foe;
        const effective=victim?typeEff(move.type.toLowerCase(),victim.tera&&victim.tera!=='Stellar'?[victim.tera.toLowerCase()]:victim.types):1;
        const weakened=victim?1-victim.hp/victim.maxHp:0;
        const own=sim.Dex.species.get(label(mon));
        const stab=own.types.includes(move.type)?1.5:1;
        let score=move.basePower*effective*stab*(move.accuracy===true?1:move.accuracy/100);
        if(score>0)score+=weakened*45+move.priority*12;
        if(target<0&&move.category!=='Status')score-=240;
        if(/allAdjacent$/.test(move.target)&&request.active.length>1)score-=20;
        if(move.category==='Status'){
          const support={tailwind:80,trickroom:45,followme:60,ragepowder:60,helpinghand:65,protect:35,wideguard:50,quickguard:40};
          score=support[move.id]??25;
          if(move.id==='tailwind'&&state.field['a-tailwind'])score=0;
          if(move.id==='protect'&&parseInt(mon.condition)<65)score+=18;
        }
        options.push({score:score+battleRandom()*(diff==='hard'?10:55),choice:'move '+(i+1)+(target?' '+target:'')});
      }
    }
    options.sort((a,b)=>b.score-a.score);
    const chosen=diff==='easy'?sample(options):options[0];
    if(!chosen)return 'pass';
    if(diff!=='easy'&&!tera&&chosen.score>120&&(active.canTerastallize||active.canMegaEvo)){
      tera=true;return chosen.choice+(active.canMegaEvo?' mega':' terastallize');
    }
    return chosen.choice;
  }).join(', ');
}

export async function playCompetitiveOffline(format){
  const owner=trainerCloud;
  const sim=await simulator();
  if(owner!==trainerCloud)return;
  const team=rosterForBattle(format,BT.team),rival=practice;
  const match=new CompetitiveMatch(sim,format,team,rival);
  B.trainer=null;
  showBattleState(match.snapshot('p').state);UI.open();
  while(!B.over){
    const snapshot=match.snapshot('p');
    try{
      if(snapshot.request&&!snapshot.request.wait&&!snapshot.submitted){
        const action=await chooseCompetitive(snapshot);
        if(action.t==='abort')return;
        match.act('p',action.t,action.choice);
      }
      const ai=match.snapshot('a');
      if(ai.request&&!ai.request.wait&&!ai.submitted){
        try{match.act('a','competitive',aiChoice(sim,match,BT.diff),true)}
        catch{match.act('a','competitive','default',true)}
      }
    }catch(error){$('bt-choice-error').textContent=error.message;continue}
    const next=match.snapshot('p');
    if(next.revision!==snapshot.revision){
      if(next.state.turn&&!B.turn)$('ar').removeAttribute('data-preview');
      await UI.replay(next.events);
      showBattleState(next.state);await paintBattleState();
    }
  }
  await UI.result(B.over);
}

export function prepareBuilder(){
  const format=$('team-comp-format'),area=$('team-showdown');
  if(format.options.length===0)format.innerHTML=formatOptions();
  const feedback=$('team-comp-status');
  const use=action=>async()=>{
    feedback.textContent='';
    const owner=trainerCloud,draft=TEAM;
    try{
      const sim=await simulator();
      if(owner!==trainerCloud||draft!==TEAM)return;
      action(sim);
    }catch(e){feedback.textContent=e.message}
  };
  $('team-showdown-import').onclick=use(sim=>{
    const roster=importRoster(sim,area.value);
    if(!roster.every(m=>all[m.id-1]?.id===m.id))throw Error('El catálogo todavía se está cargando.');
    if(new TextEncoder().encode(JSON.stringify({id:'x'.repeat(64),name:TEAM.name,m:roster})).length>4096)
      throw Error('Este equipo supera el límite de almacenamiento. Simplifica los nombres o ajustes.');
    TEAM.m=[...roster,...Array(6-roster.length).fill(null)];
    renderTeam();
    try{validateRoster(sim,roster,format.value);feedback.textContent='Equipo importado y válido.'}
    catch(e){feedback.textContent='Equipo importado. Revisa la legalidad:\n'+e.message}
  });
  $('team-showdown-export').onclick=use(sim=>{area.value=exportRoster(sim,TEAM.m.filter(Boolean));feedback.textContent='Equipo listo para copiar.'});
  $('team-showdown-check').onclick=use(sim=>{
    validateRoster(sim,area.value.trim()?importRoster(sim,area.value):TEAM.m.filter(Boolean),format.value);
    feedback.textContent='Equipo válido para '+formats[format.value].name+'.';
  });
}
