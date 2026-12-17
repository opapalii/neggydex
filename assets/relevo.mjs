import rows from './relevo-data.mjs';

const species=rows.map(([name,stats,abilities,evos],i)=>({id:i+1,name,stats,abilities,evos}));
const abilities=[...new Set(species.flatMap(s=>s.abilities))];
const labels={stats:'Estadísticas',ability:'Habilidades',evo:'Evoluciones',daily:'Reto diario'};
const stats=['PS','Atq','Def','At. E','Def. E','Vel'];
const key='neggydex_relevo_v1';
const isoDay=()=>new Date().toISOString().slice(0,10);
const slug=name=>name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'');
const el=(tag,text,cls)=>{
  const item=document.createElement(tag);
  if(text!=null)item.textContent=text;
  if(cls)item.className=cls;
  return item;
};
function button(text,action){
  const b=el('button',text);
  b.type='button';
  b.onclick=action;
  return b;
}
function dailyRandom(day){
  let seed=Number(day.replaceAll('-',''));
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
}
function sample(pool,n,random){
  const copy=pool.slice(),out=[];
  while(copy.length&&out.length<n){
    const i=Math.floor(random()*copy.length);
    out.push(copy[i]);
    copy[i]=copy[copy.length-1];
    copy.pop();
  }
  return out;
}

// Nunca se ofrece como distractor otra habilidad válida, una evolución
// alternativa o una especie con la misma distribución de estadísticas.
export function questions(mode,day,inPool=()=>true){
  const daily=mode==='daily',rng=daily?dailyRandom(day):Math.random;
  const pool=daily?species:species.filter(inPool);
  const used=new Set(),out=[];
  for(let i=0;i<6;i++){
    const kind=daily?['stats','ability','evo'][i%3]:mode;
    const valid=pool.filter(p=>!used.has(p.id)&&(kind!=='evo'||p.evos.length));
    const [target]=sample(valid,1,rng);
    if(!target)return [];
    used.add(target.id);
    let answer,wrong;
    if(kind==='stats'){
      answer=target.id;
      wrong=pool.filter(p=>p.stats.some((s,j)=>s!==target.stats[j])).map(p=>p.id);
    }else if(kind==='evo'){
      [answer]=sample(target.evos,1,rng);
      wrong=species.filter(p=>p.id!==target.id&&!target.evos.includes(p.id)).map(p=>p.id);
    }else{
      [answer]=sample(target.abilities,1,rng);
      wrong=abilities.filter(a=>!target.abilities.includes(a));
    }
    if(wrong.length<3)return [];
    out.push({kind,target,answer,options:sample([answer,...sample(wrong,3,rng)],4,rng)});
  }
  return out;
}
function read(){
  try{
    const value=JSON.parse(localStorage.getItem(key));
    if(value&&typeof value==='object'&&!Array.isArray(value))return value;
  }catch{}
  return {};
}
function store(data){
  try{localStorage.setItem(key,JSON.stringify(data));return true}catch{return false}
}
function validAnswers(record,day){
  return record?.day===day&&Array.isArray(record.picks)&&record.picks.length<=6&&
    record.picks.every(i=>Number.isInteger(i)&&i>=0&&i<4);
}
export function startRelay(area,{mode,expert,inPool,name,ability,exit}){
  const daily=mode==='daily',timed=!daily&&expert;
  const day=isoDay(),category=mode+(timed?'-15':'');
  const current=read().daily;
  let picks=daily&&validAnswers(current,day)?current.picks:[];
  let deck=questions(mode,day,inPool),timer,disposed=false,saved=true;
  const display=id=>typeof id==='string'?ability(slug(id))||id:name(id)||species[id-1].name;
  const root=el('section',null,'relay'),bar=el('div',null,'relay-bar'),body=el('div',null,'relay-stage');
  const heading=el('h3',labels[mode]),progress=el('span'),notice=el('p',null,'relay-notice');
  notice.setAttribute('role','status');
  bar.append(button('← Juegos',exit),heading,progress);
  root.append(bar,body,notice);
  area.replaceChildren(root);
  function stop(){
    disposed=true;
    clearInterval(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange',clock);
  }
  let remaining=0,tickAt=null,clockEl,expire;
  const visible=()=>!document.hidden&&area.closest('.view')?.classList.contains('on');
  function clock(){
    if(!timer)return;
    const now=performance.now();
    if(tickAt!==null)remaining-=now-tickAt;
    tickAt=visible()?now:null;
    const text=tickAt===null?'Pausa':Math.max(0,Math.ceil(remaining/1000))+' s';
    if(clockEl.textContent!==text)clockEl.textContent=text;
    if(remaining<=0)expire();
  }
  const observer=new MutationObserver(clock);
  observer.observe(area.closest('.view'),{attributes:true,attributeFilter:['class']});
  document.addEventListener('visibilitychange',clock);
  function tally(){
    let hits=0,run=0,best=0;
    for(const [i,index] of picks.entries()){
      if(deck[i].options[index]===deck[i].answer){hits++;best=Math.max(best,++run)}
      else run=0;
    }
    return {hits,best,run};
  }
  function focus(title){
    title.tabIndex=-1;
    title.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function finish(){
    clearInterval(timer);
    const {hits,best}=tally();
    progress.textContent='6 / 6';
    const title=el('h4',hits+' de 6 aciertos');
    const data=read(),history=Array.isArray(data[category+'-best'])?data[category+'-best']:[];
    const records=el('ol',null,'relay-records');
    for(const record of history.slice(0,5)){
      if(record&&Number.isInteger(record.hits)&&Number.isInteger(record.best)&&typeof record.day==='string'){
        records.append(el('li',record.hits+'/6 · racha de '+record.best+' · '+record.day));
      }
    }
    const recap=el('ol',null,'relay-review');
    for(const [i,q] of deck.entries()){
      const ok=q.options[picks[i]]===q.answer;
      const topic=q.kind==='stats'?'Estadísticas':display(q.target.id);
      recap.append(el('li',(ok?'✓ ':'✕ ')+topic+' → '+display(q.answer),ok?'hit':'miss'));
    }
    const left=el('section'),right=el('section'),result=el('div',null,'relay-result');
    left.append(el('p','Mejor racha de la partida · '+best),recap);
    right.append(el('h5','Mejores partidas locales'),records);
    result.append(left,right);
    body.replaceChildren(title,result);
    if(daily)body.append(el('p','Reto completado. Habrá otro a las 00:00 UTC.'),button('Volver a juegos',exit));
    else body.append(button('Otra partida',()=>{picks=[];deck=questions(mode,day,inPool);question()}));
    notice.textContent=saved?'':'El navegador no ha permitido guardar el resultado.';
    focus(title);
  }
  function save(){
    const data=read();
    if(daily)data.daily={day,picks};
    if(picks.length===6){
      const k=category+'-best';
      const previous=Array.isArray(data[k])?data[k].filter(r=>r&&Number.isInteger(r.hits)&&Number.isInteger(r.best)&&(!daily||r.day!==day)):[];
      data[k]=[{day,...tally()},...previous].sort((a,b)=>b.hits-a.hits||b.best-a.best).slice(0,5);
    }
    if(daily||picks.length===6)saved=store(data);
  }
  function question(){
    if(disposed)return;
    if(picks.length===6)return finish();
    const q=deck[picks.length],{kind,target}=q;
    progress.textContent=(picks.length+1)+' / 6';
    const hud=el('div',null,'relay-hud');
    clockEl=el('span',timed?'15 s':'Sin reloj');
    hud.append(el('b',labels[kind]),el('span','Racha '+tally().run),clockEl);
    const title=el('h4',kind==='stats'?'¿De quién son estas estadísticas base?':
      kind==='ability'?'¿Qué habilidad puede tener '+display(target.id)+'?':'¿En qué especie evoluciona directamente '+display(target.id)+'?');
    body.replaceChildren(hud,title);
    if(kind==='stats'){
      const chart=el('div',null,'relay-chart');
      target.stats.forEach((value,i)=>{
        const col=el('div'),bar=el('i');
        bar.style.setProperty('--level',Math.round(value/255*100)+'%');
        col.append(el('b',value),bar,el('span',stats[i]));
        chart.append(col);
      });
      body.append(chart);
    }
    const choices=el('div',null,'relay-choices'),feedback=el('p',null,'relay-feedback');
    feedback.setAttribute('role','status');
    let done=false;
    const answer=index=>{
      if(disposed||done)return;
      done=true;
      clearInterval(timer);timer=null;
      picks.push(index);
      save();
      const ok=q.options[index]===q.answer;
      for(const [i,b] of [...choices.children].entries()){
        b.disabled=true;
        if(q.options[i]===q.answer)b.className='hit';
        else if(i===index)b.className='miss';
      }
      const extra=kind==='ability'?target.abilities.map(display).join(' · '):
        kind==='evo'?target.evos.map(display).join(' · '):display(q.answer)+' · Total '+target.stats.reduce((a,b)=>a+b,0);
      feedback.textContent=(ok?'¡Acierto! ':index<0?'Tiempo agotado. ':'Respuesta incorrecta. ')+extra;
      notice.textContent=saved?'':'El navegador no ha permitido guardar el progreso.';
      const next=button(picks.length===6?'Ver resultado':'Siguiente',question);
      next.className='relay-next';
      body.append(next);next.focus();
    };
    q.options.forEach((option,i)=>choices.append(button(display(option),()=>answer(i))));
    body.append(choices,feedback);
    focus(title);
    if(timed){
      remaining=15000;tickAt=null;expire=()=>answer(-1);
      timer=setInterval(clock,200);clock();
    }
  }
  if(!deck.length)body.append(el('p','Faltan especies para seis preguntas. Amplía la selección de generaciones en Juegos.'));
  else question();
  return stop;
}
