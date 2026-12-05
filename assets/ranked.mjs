import {achievements} from '../online/progression.mjs?v=18';

const $=id=>document.getElementById('ranked-'+id);
const labels={individual:'Individual',vgc:'VGC',general:'General'};
const outcomes={win:'Victoria',loss:'Derrota',draw:'Empate'};
const scoring={'protected':'ELO protegido','pair-limit':'Límite de cruces alcanzado','early-win':'Victoria sin ELO por salida temprana'};
const reasons={resign:'Rendición',disconnect:'Desconexión',played:'Combate completado'};
const dates=new Intl.DateTimeFormat('es',{dateStyle:'medium'});
const number=new Intl.NumberFormat('es-ES');
export const signed=value=>value>0?'+'+value:String(value);
function node(tag,text,className){
  const element=document.createElement(tag);
  if(text!==undefined)element.textContent=text;
  if(className)element.className=className;
  return element;
}
function emblem(rank){
  const badge=node('span',undefined,'ranked-emblem');
  badge.dataset.tier=rank.id;
  badge.setAttribute('aria-hidden','true');
  badge.append(node('i'));
  return badge;
}
function score(ladder,stats){
  const article=node('article',undefined,'ranked-score');
  const details=node('div');
  details.append(node('h2',labels[ladder]),node('strong',number.format(stats.rating)+' ELO'),
    node('p',stats.rank.name),node('small','Máximo · '+stats.peakRank.name+' · '+number.format(stats.peak)));
  article.append(emblem(stats.rank),details);
  return article;
}

export function showRankedResult(container,result){
  const delta=result.after-result.before;
  const panel=node('div',undefined,'ranked-result');
  panel.dataset.change=delta>0?'up':delta<0?'down':'equal';
  if(delta>0&&result.rank.name!==result.previousRank.name)panel.classList.add('ranked-promotion');
  panel.setAttribute('role','status');
  const label=panel.classList.contains('ranked-promotion')?'Ascenso · '+result.rank.name:result.rank.name;
  const value=scoring[result.status]??`${signed(delta)} ELO · ${number.format(result.after)}`;
  panel.append(emblem(result.rank),node('strong',label),node('span',value));
  container.prepend(panel);
}

export function setupRanked(client,{openLeague,prepare,refreshProgress}){
  const controls=[...$('data').querySelectorAll('[data-ladder]')];
  let ladder='individual',selected='',data,version=0;
  const claimed=new Set();
  $('league').onclick=$('login').onclick=openLeague;
  document.addEventListener('trainer-ranked-logout',()=>{
    version++;data=null;selected='';ladder='individual';claimed.clear();
    $('data').hidden=true;
    $('data').removeAttribute('aria-busy');
  });
  function render(){
    const {season,seasons,active,next,standings,history,ratings,rewards}=data;
    $('data').hidden=!season;
    $('status').textContent=season?'':next?'Próxima temporada: '+next.name+' · '+dates.format(next.start):'Aún no hay una temporada de Ranked.';
    $('season-line').textContent=season?`${season.name} · ${dates.formatRange(season.start,season.end)}`:'Competición Online';
    if(!season)return;
    $('season').replaceChildren(...seasons.map(item=>Object.assign(node('option',item.name+(item.id===active?' · En juego':'')),{value:item.id})));
    $('season').value=season.id;
    controls.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.ladder===ladder)));
    $('scores').replaceChildren(...Object.entries(ratings).map(([key,stats])=>score(key,stats)));
    $('hero-emblem').dataset.tier=(ratings[ladder]??ratings.individual).rank.id;
    $('play').hidden=ladder==='general'||season.id!==active;
    const formatOption=[...document.getElementById('bt-format').options].find(option=>option.value===season.formats[ladder]);
    $('format').textContent=formatOption?.textContent??'';
    $('prizes').hidden=!rewards.length;
    $('prize-names').textContent=rewards.map(id=>achievements.find(achievement=>achievement.id===id)?.name).filter(Boolean).join(' · ');
    $('claim').disabled=claimed.has(season.id);
    $('claim').textContent=claimed.has(season.id)?'Añadidas al pasaporte':'Reclamar en el pasaporte';
    $('board-empty').hidden=standings.length>0;
    $('board').hidden=!standings.length;
    let position=0,last;
    $('board').tBodies[0].replaceChildren(...standings.map((row,index)=>{
      if(row.rating!==last)position=index+1;
      last=row.rating;
      const tr=node('tr');
      if(row.self)tr.dataset.self='true';
      const trainer=node('th',row.alias);trainer.scope='row';
      trainer.append(node('small',row.self?'Tú · '+row.tag:row.tag));
      const rank=node('td');rank.append(emblem(row.rank),node('span',row.rank.name));
      tr.append(node('td',position),trainer,rank,node('td',number.format(row.rating)));
      return tr;
    }));
    $('history-empty').hidden=history.length>0;
    $('history').replaceChildren();
    appendHistory(history,data.before);
  }
  function appendHistory(history,before){
    $('history-more').hidden=!before;
    $('history').append(...history.map(game=>{
      const row=node('li'),text=node('div');
      row.dataset.outcome=game.outcome;
      const date=node('time',dates.format(game.at));date.dateTime=new Date(game.at).toISOString();
      text.append(node('strong',outcomes[game.outcome]+' · '+labels[game.ladder]),
        node('small',game.rival+' · '+reasons[game.reason]+' · '),date);
      if(scoring[game.status])text.append(node('small',' · '+scoring[game.status]));
      row.append(text,node('strong',signed(game.after-game.before)+' ELO'));
      return row;
    }));
  }
  async function refresh(){
    const current=++version;
    $('login').hidden=client.authenticated;
    if(!client.authenticated){
      $('hero-emblem').dataset.tier='cobalt';
      $('season-line').textContent='Competición Online';
      $('status').textContent='Inicia sesión con tu cuenta de entrenador para jugar y consultar tus resultados.';
      $('data').hidden=true;$('data').removeAttribute('aria-busy');data=null;selected='';claimed.clear();
      return;
    }
    $('status').textContent='Cargando clasificación…';
    $('data').setAttribute('aria-busy','true');
    $('prepare').disabled=true;
    try{
      const next=await client.ranked({ladder,...(selected?{season:selected}:{})});
      if(current!==version||!client.authenticated)return;
      data=next;render();
    }catch(error){
      if(current!==version)return;
      $('status').textContent=error.message;
      if(!data)$('data').hidden=true;
    }finally{
      if(current===version){$('data').removeAttribute('aria-busy');$('prepare').disabled=false}
    }
  }
  controls.forEach(button=>button.onclick=()=>{ladder=button.dataset.ladder;void refresh()});
  $('season').onchange=()=>{selected=$('season').value;void refresh()};
  $('history-more').onclick=async()=>{
    const current=data,request=version;
    if(!current?.before)return;
    $('history-more').disabled=true;
    try{
      const page=await client.ranked({season:current.season.id,ladder:current.ladder,before:current.before});
      if(request!==version||current!==data)return;
      current.before=page.before;
      appendHistory(page.history,page.before);
    }catch(error){if(request===version)$('status').textContent=error.message}
    finally{$('history-more').disabled=false}
  };
  $('prepare').onclick=()=>{
    const season=data?.season;
    if(!season||season.id!==data.active||data.ladder==='general')return;
    if(!prepare(data.ladder,season.formats[data.ladder],$('format').textContent)){
      $('status').textContent='Vuelve a la arena y termina tu combate antes de buscar otro.';
    }
  };
  $('claim').onclick=async()=>{
    const season=data.season.id;
    $('claim').disabled=true;
    try{
      await client.claimRanked(season);
      if(!client.authenticated||!data)return;
      claimed.add(season);
      await refreshProgress();
      if(season===data?.season.id){render();$('status').textContent='Recompensas añadidas al pasaporte de la Liga.'}
    }catch(error){
      if(season===data?.season.id){$('status').textContent=error.message;$('claim').disabled=false}
    }
  };
  return {refresh};
}
