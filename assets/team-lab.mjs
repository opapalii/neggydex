import {simulator} from '../online/competitive.mjs?v=14';

const tabs=[['res','Resumen'],['def','Defensa'],['off','Ataque'],['plan','Relevos'],['sta','Estadísticas']];
const statKeys=['hp','attack','defense','special-attack','special-defense','speed'];
let byNumber;
function speciesFor(dex,slot){
  byNumber??=new Map(dex.species.all().filter(p=>p.num>0&&(!p.forme||p.name===p.baseSpecies)).map(p=>[p.num,p]));
  const species=slot.species?dex.species.get(String(slot.species)):byNumber.get(slot.id);
  if(!species?.exists||species.num!==slot.id)throw Error('Especie o forma desconocida.');
  return species;
}

export async function formData(slot){
  const {Dex}=await simulator(),species=speciesFor(Dex,slot);
  return {
    types:species.types.map(t=>t.toLowerCase()),
    stats:Object.entries(species.baseStats).map(([key,v])=>({stat:{name:({atk:'attack',def:'defense',spa:'special-attack',spd:'special-defense',spe:'speed'})[key]||key},base_stat:v})),
    abilities:Object.entries(species.abilities).map(([key,name])=>({ability:{name:name.toLowerCase().replaceAll(' ','-')},is_hidden:key==='H'}))
  };
}

export async function suggest(details,slot,labels){
  const {Dex}=await simulator();
  if(!details.isConnected||!details.open)return;
  const items=document.getElementById('team-items'),natures=document.getElementById('team-natures');
  if(!items.children.length){
    const names=Dex.items.all().filter(item=>!item.isNonstandard||item.isNonstandard==='Past').map(x=>x.name).sort();
    items.replaceChildren(...names.map(name=>new Option(name,name)));
    const stats=Object.fromEntries(labels);
    natures.replaceChildren(...Dex.natures.all().map(n=>new Option(
      n.plus?'+'+stats[n.plus]+' / −'+stats[n.minus]:'Neutra',n.name)));
  }
  const abilities=speciesFor(Dex,slot).abilities;
  details.querySelector('datalist').replaceChildren(...Object.entries(abilities).map(([key,value])=>
    new Option(key==='H'?'Oculta':'Normal',value)));
}

// Mismo nivel para todo el equipo. La comparación es previa a objetos y efectos del turno.
export function speedRows(sim,members){
  const battle=new sim.Battle({formatid:'gen9ou'});
  try{
    return members.map(({p,s})=>{
      const species=speciesFor(sim.Dex,s),nature=sim.Dex.natures.get(String(s.nature||'Serious'));
      const speEV=s.evs?.spe??0,speIV=s.ivs?.spe??31;
      if(!nature.exists||!Number.isInteger(speEV)||speEV<0||speEV>252||!Number.isInteger(speIV)||speIV<0||speIV>31)return {name:p.es};
      const value=level=>battle.statModify(species.baseStats,{level,nature:nature.name,evs:{spe:speEV},ivs:{spe:speIV}},'spe');
      return {name:p.es,speEV,speIV,nature:nature.name,fifty:value(50),hundred:value(100)};
    }).sort((a,b)=>(b.fifty||0)-(a.fifty||0));
  }finally{battle.destroy()}
}

async function speedTable(mem){
  try{
    const rows=speedRows(await simulator(),mem);
    return `<h3>Velocidad antes del turno</h3>
      <p class="hint">Orden al nivel 50 con los EV, IV y naturaleza guardados. Sin objetos, habilidades ni efectos de campo. Se comparan las especies del simulador de novena generación.</p>
      <div class="tw" tabindex="0"><table class="stt"><thead><tr><th>Pokémon</th><th>Nv. 50</th><th>Nv. 100</th><th>EV</th><th>IV</th><th>Naturaleza</th></tr></thead>
      <tbody>${rows.map(r=>`<tr><th class="rn">${r.name}</th>${r.fifty?`<td><b>${r.fifty}</b></td><td>${r.hundred}</td><td>${r.speEV}</td><td>${r.speIV}</td><td>${r.nature}</td>`:'<td colspan="5">Revisa la naturaleza, los EV y los IV.</td>'}</tr>`).join('')}</tbody></table></div>`;
  }catch{return '<p role="status">No se pudo consultar la velocidad. Revisa las formas importadas y vuelve a abrir Estadísticas.</p>'}
}

export function relayPlan(members,types,chart){
  return types.map(type=>{
    const weak=members.filter(m=>m.mu[type]>1);
    const safe=members.filter(m=>m.mu[type]<1).sort((a,b)=>a.mu[type]-b.mu[type]);
    const options=types.filter(t=>chart[type][t]<1).sort((a,b)=>chart[type][a]-chart[type][b]);
    return {type,weak,safe,options};
  }).filter(x=>x.weak.length).sort((a,b)=>Number(!!a.safe.length)-Number(!!b.safe.length)||b.weak.length-a.weak.length);
}

const cell=v=>v===0?'<td class="m0">0</td>':v>=4?'<td class="m4">4</td>':v>1?'<td class="m2">2</td>':v===.25?'<td class="mq">¼</td>':v<1?'<td class="mres">½</td>':'<td>1</td>';
const meter=(l,v,t)=>`<div class="meter"><span>${l}</span><div class="mt"><i style="width:${v}%;background:${v>=70?'var(--ok)':v>=45?'var(--warn)':'var(--bad)'}"></i></div><b>${t||v+'%'}</b></div>`;
export async function analysisHTML(tab,mem,{matchups,CH,TYPES,tn,tc,mini,esc,badge,abiName,AB_IMM}){
  const thT=t=>`<th scope="col" title="${tn(t)}" aria-label="${tn(t)}"><span class="tb" style="--badge-color:${tc(t)}">${tn(t).slice(0,3)}</span></th>`;
  const TL=Object.keys(TYPES),names=a=>a.map(m=>m.p.es).join(', ');
  const tabsHTML=`<div class="atabs" role="group" aria-label="Informe del equipo">${tabs.map(([k,l])=>`<button class="${k===tab?'on':''}" aria-pressed="${k===tab}" onclick="setTab('${k}')">${l}</button>`).join('')}</div>`;
  for(const m of mem){
    m.p={...m.p,es:esc(m.s.species||m.p.es),types:m.s.species?m.d?.types:m.p.types};
    if(!m.p.types?.length)return tabsHTML+'<p class="hint">Faltan datos de tipo. Reintenta la carga desde el puesto.</p>';
    m.d??={stats:[],abilities:[]};
    m.st=Object.fromEntries(m.d.stats.map(x=>[x.stat.name,x.base_stat]));
    m.mu=matchups(m.p.types);
    const dm=m.s.mv.filter(x=>x.c!=='status').map(x=>x.t);
    m.off=[...new Set(dm)];
    const a=m.st.attack,e=m.st['special-attack'],atk=Math.max(a,e),bulk=m.st.hp+m.st.defense+m.st['special-defense'];
    const physical=m.s.mv.some(x=>x.c==='physical'),special=m.s.mv.some(x=>x.c==='special');
    m.kind=physical?(special?'Mixto':'Físico'):special?'Especial':m.s.mv.length?'Apoyo':'Sin ataques';
    m.role=!statKeys.every(k=>Number.isFinite(m.st[k]))?'Sin datos':atk>=100&&m.st.speed>=100?'Atacante rápido':atk>=100?'Atacante potente':bulk>=300?'Tanque':m.st.speed>=95?'Veloz':'Equilibrado';
    m.tot=Object.values(m.st).reduce((x,y)=>x+y,0);
  }
  const wk={},rs={},im={},best={};
  TL.forEach(t=>{wk[t]=mem.filter(m=>m.mu[t]>1);rs[t]=mem.filter(m=>m.mu[t]<1);im[t]=mem.filter(m=>m.mu[t]===0)});
  const offT=mem.flatMap(m=>m.off);
  TL.forEach(d=>{best[d]=offT.length?Math.max(...offT.map(a=>CH[a][d]!==undefined?CH[a][d]:1)):null});
  const defS=Math.round(100*TL.filter(t=>rs[t].length>=wk[t].length).length/18),offS=Math.round(100*TL.filter(t=>best[t]>=2).length/18);
  /* Consejos */
  const tips=[],P=(c,t)=>tips.push(`<li class="${c}">${t}</li>`);
  if(mem.length<6)P('info',`Te faltan <b>${6-mem.length}</b> Pokémon para completar el equipo.`);
  TL.forEach(t=>{
    if(wk[t].length>=3)P('bad',`<b>${wk[t].length} Pokémon débiles a ${tn(t)}</b> (${names(wk[t])}). Un solo atacante ${tn(t)} puede desmontar medio equipo.`);
    else if(wk[t].length===2&&!rs[t].length)P('warn',`Dos débiles a ${tn(t)} y ninguno lo resiste: ${names(wk[t])}.`);
  });
  mem.forEach(m=>{const q=TL.filter(t=>m.mu[t]>=4);if(q.length)P('warn',`<b>${m.p.es}</b> es débil x4 a ${q.map(tn).join(', ')}.`)});
  const nr=TL.filter(t=>!rs[t].length);if(nr.length)P(nr.length>5?'bad':'warn',`Ningún Pokémon resiste: <b>${nr.map(tn).join(', ')}</b>.`);
  const unc=TL.filter(t=>best[t]<2);
  if(unc.length)P(unc.length>5?'bad':'warn',`Sin cobertura súper eficaz contra: <b>${unc.map(tn).join(', ')}</b>.${mem.some(m=>!m.off.length)?' Añade movimientos a tus Pokémon para afinar esta cobertura.':''}`);
  else P('ok','Tu equipo golpea súper eficaz a los 18 tipos.');
  const imt=TL.filter(t=>im[t].length);if(imt.length)P('ok',`Inmunidades de tipo: ${imt.map(t=>`<b>${tn(t)}</b> (${names(im[t])})`).join(', ')}. Comprueba las habilidades rivales antes del cambio.`);
  mem.forEach(m=>(m.d.abilities||[]).forEach(a=>{const t=AB_IMM[a.ability.name];if(t&&m.mu[t]!==0)P('ok',`<b>${m.p.es}</b> puede anular ${tn(t)} con ${esc(abiName(a.ability.name))}${a.is_hidden?' (habilidad oculta)':''}.`)}));
  const fast=mem.filter(m=>m.st.speed>=100);
  if(mem.length>=4&&mem.every(m=>m.role!=='Sin datos')){
    if(!fast.length)P('warn','Ningún Pokémon tiene Velocidad base 100 o más: dependerás de prioridad, Trick Room o control de velocidad.');
    else P('ok',`${fast.length} Pokémon con Velocidad base ≥100 (${names(fast)}).`);
    const ph=mem.some(m=>m.s.mv.some(x=>x.c==='physical')),sp=mem.some(m=>m.s.mv.some(x=>x.c==='special'));
    if(ph!==sp)P('warn',`Equipo muy ${ph?'físico':'especial'}: un muro ${ph?'físico':'especial'} lo frenará con facilidad. Mezcla los dos tipos de atacantes.`);
    if(!mem.some(m=>m.role==='Tanque'))P('info','No hay ningún tanque claro (PS+Def+Def.Esp ≥300): considera un pivote resistente.');
  }
  const tc2={};mem.forEach(m=>m.p.types.forEach(t=>tc2[t]=(tc2[t]||0)+1));
  Object.entries(tc2).filter(([,n])=>n>=3).forEach(([t,n])=>P('info',`${n} Pokémon comparten tipo ${tn(t)}: poca variedad.`));
  /* Matriz defensiva */
  const mx=`<div class="tw" tabindex="0"><table class="mxt"><thead><tr><th></th>${TL.map(thT).join('')}</tr></thead><tbody>${mem.map(m=>`<tr><th class="rn"><img src="${mini(m.p.id)}" alt="">${m.p.es}</th>${TL.map(t=>cell(m.mu[t])).join('')}</tr>`).join('')}</tbody><tfoot>
    <tr><th class="rn">Débiles</th>${TL.map(t=>`<td class="${wk[t].length>=3?'m4':wk[t].length?'m2':''}">${wk[t].length||''}</td>`).join('')}</tr>
    <tr><th class="rn">Resisten</th>${TL.map(t=>`<td class="${rs[t].length?'mres':''}">${rs[t].length||''}</td>`).join('')}</tr></tfoot></table></div>
    <div class="leg"><span class="m4">4</span> muy débil <span class="m2">2</span> débil <span class="mres">½</span> resiste <span class="mq">¼</span> resiste mucho <span class="m0">0</span> inmune</div>`;
  /* Cobertura */
  const cov=`<div class="cvg">${TL.map(t=>{const b=best[t];const c=b>=2?'ok':b===0?'no':b<1?'bad':'mid';return `<div class="cv ${c}">${badge(t)}<b>${b===null?'—':b>=2?'x'+b:b===0?'x0':b<1?'x½':'x1'}</b></div>`}).join('')}</div>
    <div class="offl">${mem.map(m=>`<div><span class="on2"><img src="${mini(m.p.id)}" alt="">${m.p.es}</span>${m.off.map(badge).join('')}<small>${m.off.length?'movimientos':'sin ataques de daño'}</small></div>`).join('')}</div>`;
  /* Stats */
  const K=[['hp','PS'],['attack','Atq'],['defense','Def'],['special-attack','AtE'],['special-defense','DeE'],['speed','Vel']];
  const mxv=Object.fromEntries(K.map(([k])=>[k,Math.max(...mem.map(m=>m.st[k]))]));
  const avg=k=>Math.round(mem.reduce((x,m)=>x+m.st[k],0)/mem.length);
  const stt=mem.some(m=>m.role==='Sin datos')?'<p class="hint">Faltan estadísticas de la ficha. Reintenta la carga desde el puesto.</p>':`<div class="tw" tabindex="0"><table class="stt"><thead><tr><th></th>${K.map(([,l])=>`<th>${l}</th>`).join('')}<th>Total</th><th>Rol</th></tr></thead><tbody>${mem.map(m=>`<tr><th class="rn"><img src="${mini(m.p.id)}" alt="">${m.p.es}</th>${K.map(([k])=>`<td class="sv ${m.st[k]===mxv[k]?'top':''}" style="--w:${Math.min(100,m.st[k]/160*100)}%">${m.st[k]}</td>`).join('')}<td>${m.tot}</td><td><span class="role">${m.role}</span> <small>${m.kind}</small></td></tr>`).join('')}</tbody><tfoot><tr><th class="rn">Media</th>${K.map(([k])=>`<td class="sv" style="--w:${Math.min(100,avg(k)/160*100)}%">${avg(k)}</td>`).join('')}<td>${Math.round(mem.reduce((x,m)=>x+m.tot,0)/mem.length)}</td><td></td></tr></tfoot></table></div>`;
  const comp=Object.entries(tc2).sort((x,y)=>y[1]-x[1]).map(([t,n])=>`<span class="cp">${badge(t)}<b>×${n}</b></span>`).join('');
  const roles=[...new Set(mem.map(m=>m.kind))].map(kind=>`<li><b>${kind}</b> ${names(mem.filter(m=>m.kind===kind))}</li>`).join('');
  if(tab==='plan'){
    const rows=relayPlan(mem,TL,CH);
    return tabsHTML+`<section class="panel"><h3>Amenazas y relevos</h3>
      <p class="hint">Primero se muestran los ataques sin una entrada resistente. Revisa también el segundo tipo, los objetos y las habilidades.</p>
      <ul class="tips team-relays">${rows.map(({type,weak,safe,options})=>`<li class="${safe.length?'ok':'warn'}">${badge(type)}
        <span>${weak.map(m=>m.p.es+' ×'+m.mu[type]).join(', ')}</span>
        <strong>${safe.length?'Puede entrar '+safe.map(m=>m.p.es+' ×'+m.mu[type].toLocaleString('es')).join(', '):'Sin relevo. Busca resistencia en '+options.map(tn).join(', ')+'.'}</strong></li>`).join('')}</ul></section>`;
  }
  const body={
    res:`<div class="meters">${meter('Defensa',defS)}${meter('Cobertura ofensiva',offS)}${meter('Equipo completo',Math.round(mem.length/6*100),mem.length+'/6')}</div>
      <div class="pgrid"><div class="panel"><h3>Consejos competitivos</h3><ul class="tips">${tips.join('')}</ul></div>
      <div class="panel"><h3>Tipos del equipo</h3><div class="comp">${comp}</div><h3>Funciones según los movimientos</h3><ul class="tips">${roles}</ul></div></div>`,
    def:`<div class="panel"><h3>Debilidades y resistencias</h3><p class="hint">Cada fila es un Pokémon y cada columna un tipo de ataque que recibe. Rojo = débil, verde = resiste, gris = inmune.</p>${mx}</div>`,
    off:`<div class="panel"><h3>Cobertura ofensiva</h3><p class="hint">Mejor multiplicador por tipo de los ataques elegidos contra un solo tipo. No incluye movimientos de estado ni habilidades.</p>${cov}</div>`,
    sta:`<div class="panel"><h3>Estadísticas base y perfil estimado</h3>${stt}${tab==='sta'?await speedTable(mem):''}</div>`
  }[tab];
  return tabsHTML+body;
}
