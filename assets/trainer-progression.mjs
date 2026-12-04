import {achievementStats,achievements,cosmetics,equippedRewards,experienceFor,levelInfo,progressState,unlockAchievements,validActivity} from '../online/progression.mjs?v=18';

const guestKey='neggydex_progress_guest';
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}};
const guest=progressState({progress:read(guestKey,null)});
const section=document.getElementById('trainer-progress');
const list=document.getElementById('progress-log');
const status=document.getElementById('progress-status');
let owner=null,accountState=null,client,retry;

const state=()=>owner?accountState:guest;
export function appearance(data=state()){
  const equipped=data?.equipped||{};
  return {...equipped,titleName:achievements.find(a=>a.id===equipped.title)?.name||''};
}

function render(){
  const data=state();
  section.hidden=false;
  if(!data)return;
  const stats=achievementStats(data,Object.hasOwn(data.earned,'dev'));
  const level=levelInfo(experienceFor(data));
  section.querySelector('h2').textContent=owner?'Pasaporte de la Liga':'Pasaporte de invitado';
  document.getElementById('progress-level').textContent='Nivel '+level.level+' / '+level.experience+' EXP';
  const meter=document.getElementById('progress-meter');
  meter.max=level.next;meter.value=level.into;
  meter.setAttribute('aria-valuetext',level.into+' de '+level.next+' EXP para el siguiente nivel');
  document.getElementById('progress-counts').textContent=stats.discoveries+' especies descubiertas · '+stats.records+' marcas de Arcade · '+stats.practiceWins+' modalidades de práctica ganadas · '+stats.matches+' combates verificados · '+stats.wins+' victorias verificadas';
  const title=appearance(data);
  const guestTitle=document.getElementById('progress-guest-title');
  guestTitle.textContent=title.titleName;
  guestTitle.hidden=!!owner||!title.titleName;
  const titleElement=document.getElementById('progress-title');
  titleElement.textContent=title.titleName;titleElement.className=title.title==='dev'?'dev-title':'league-earned-title';
  titleElement.hidden=!title.titleName;
  document.getElementById('trainer-profile').dataset.rewardBackground=title.background||'';
  document.getElementById('trainer-card').dataset.rewardFrame=title.frame||'';
  document.getElementById('progress-ranked-badge').hidden=title.badge!=='ranked-bronze-badge';
  const focused=document.activeElement?.dataset.reward;
  list.replaceChildren();
  for(const group of new Set(achievements.map(a=>a.group))){
    const items=achievements.filter(a=>a.group===group&&(a.id!=='dev'||stats.founder));
    if(!items.length)continue;
    const block=document.createElement('section'),heading=document.createElement('h3');
    heading.textContent=group;block.append(heading);list.append(block);
    for(const a of items){
      const earned=Object.hasOwn(data.earned,a.id);
      const row=document.createElement('article');
      row.className='progress-medal';row.dataset.earned=String(earned);
      const icon=document.createElement('span');icon.className='medal-icon';icon.textContent=a.icon;icon.setAttribute('aria-hidden','true');
      const info=document.createElement('div'),name=document.createElement('strong'),details=document.createElement('p'),meta=document.createElement('small');
      name.textContent=a.name;details.textContent=a.description;
      meta.textContent=a.rarity+' · '+(a.verified?'Verificado por el servidor':'Actividad local')+' · '+(a.metric?Math.min(stats[a.metric],a.goal)+'/'+a.goal:Number(earned)+'/1')+
        (earned?' · '+new Date(data.earned[a.id]).toLocaleDateString('es'):'');
      info.append(name,details,meta);row.append(icon,info);block.append(row);
      if(earned)row.append(rewardButton('title',a));
    }
  }
  const rewards=document.getElementById('progress-rewards');rewards.replaceChildren();
  for(const reward of cosmetics){
    const row=document.createElement('li');
    if(Object.hasOwn(data.earned,reward.unlock))row.append(rewardButton(reward.kind,reward));
    else row.textContent=reward.name+' · '+achievements.find(a=>a.id===reward.unlock).name;
    rewards.append(row);
  }
  if(focused)section.querySelector('[data-reward="'+focused+'"]')?.focus({preventScroll:true});
  document.dispatchEvent(new Event('trainer-appearance'));
}

function rewardButton(kind,reward){
  const button=document.createElement('button');
  const equipped=state().equipped[kind]===reward.id;
  button.type='button';button.className='btn alt';button.dataset.reward=reward.id;
  button.setAttribute('aria-pressed',String(equipped));
  button.textContent=kind==='title'?(equipped?'Quitar título':'Equipar título'):reward.name;
  button.setAttribute('aria-label',(equipped?'Quitar ':'Equipar ')+reward.name);
  button.onclick=async()=>{
    button.disabled=true;
    const current=owner,id=equipped?'':reward.id;
    try{
      if(current){
        const result=await client.saveProgress({equip:{kind,id}});
        if(owner===current){apply(result);void refresh()}
      }else{
        if(id)guest.equipped[kind]=id;
        else delete guest.equipped[kind];
        guest.equipped=equippedRewards(guest);write(guestKey,guest);render();
      }
    }catch(error){status.textContent=error.message}
    finally{button.disabled=false}
  };
  return button;
}

function apply(data){
  const previous=accountState;accountState=data;
  if(previous)announce(Object.keys(data.earned).filter(id=>!Object.hasOwn(previous.earned,id)));
  render();
}
function announce(ids){
  if(!ids.length)return;
  status.textContent='Desbloqueado: '+ids.map(id=>achievements.find(a=>a.id===id)?.name).filter(Boolean).join(', ');
  document.dispatchEvent(new Event('trainer-unlock'));
}

async function flush(current=owner){
  if(!current||current.busy||!current.pending.size)return;
  clearTimeout(retry);
  current.busy=true;
  const activity=[...current.pending].slice(0,40);
  try{
    const data=await client.saveProgress({activity});
    if(current!==owner)return;
    for(const key of activity)current.pending.delete(key);
    write(current.key,[...current.pending]);apply(data);
  }catch{
    if(current===owner){status.textContent='Actividad pendiente de sincronización.';retry=setTimeout(flush,15000)}
    return;
  }finally{current.busy=false}
  if(current===owner&&current.pending.size)queueMicrotask(()=>flush(current));
}

export function presentationTitle(id){
  const item=achievements.find(a=>a.id===id);
  return item?item.name+(item.verified?'':' (actividad local)'):'';
}
export function show(){render();void refresh()}

export async function activate(accountKey,api){
  client=api;clearTimeout(retry);accountState=null;
  owner=accountKey?{key:'neggydex_progress_pending:'+accountKey,pending:new Set(),busy:false}:null;
  const current=owner;
  if(current){
    current.pending=new Set(read(current.key,[]).filter(validActivity));
    await refresh(current);
    void flush(current);
  }else{status.textContent='';render()}
}

let refreshVersion=0;
export async function refresh(current=owner){
  if(!current||current.busy)return;
  const version=++refreshVersion;
  try{
    const result=await client.progress();
    if(current===owner&&version===refreshVersion&&!current.busy)apply(result);
  }catch(error){if(current===owner){status.textContent=error.message;section.hidden=false}}
}

document.addEventListener('trainer-activity',({detail:key})=>{
  if(!validActivity(key))return;
  if(owner){
    if(Object.hasOwn(accountState?.activity||{},key)||owner.pending.has(key))return;
    owner.pending.add(key);write(owner.key,[...owner.pending]);
    if(!owner.busy){clearTimeout(retry);retry=setTimeout(flush,750)}
  }else if(!Object.hasOwn(guest.activity,key)){
    const before=Object.keys(guest.earned),now=Date.now();
    guest.activity[key]=now;unlockAchievements(guest,now);write(guestKey,guest);
    announce(Object.keys(guest.earned).filter(id=>!before.includes(id)));
    if(section.getClientRects().length)render();
  }
});
window.addEventListener('online',()=>{void flush();void refresh()});
render();
