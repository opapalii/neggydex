import {formats} from './competitive.mjs';

export const rankedFormats={
  individual:{name:'Individual',defaultFormat:'gen9ou'},
  vgc:{name:'VGC',defaultFormat:'gen9vgc2025regi'}
};

export function rankedSeasons(source='[]') {
  const input=JSON.parse(source);
  if(!Array.isArray(input)||input.length>24)throw Error('RANKED_SEASONS debe contener hasta 24 temporadas.');
  const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const seasons=input.map(season=>{
    if(!isObject(season)||Object.keys(season).some(key=>!['id','name','startsAt','endsAt','formats'].includes(key))){
      throw Error('Temporada Ranked inválida.');
    }
    const {id,name,startsAt,endsAt,formats:overrides}=season;
    const start=Date.parse(startsAt),end=Date.parse(endsAt);
    const utc=(value,time)=>Number.isFinite(time)&&new Date(time).toISOString().replace('.000Z','Z')===value;
    if(typeof id!=='string'||!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)||typeof name!=='string'||!name.trim()||name.length>60||
      !utc(startsAt,start)||!utc(endsAt,end)||!(end>start))throw Error('Temporada Ranked inválida.');
    if(Object.hasOwn(season,'formats')&&(!isObject(overrides)||Object.keys(overrides).some(key=>!Object.hasOwn(rankedFormats,key)))){
      throw Error('Escaleras desconocidas en la temporada Ranked.');
    }
    const rules={};
    for(const [ladder,{defaultFormat}] of Object.entries(rankedFormats)){
      const format=overrides&&Object.hasOwn(overrides,ladder)?overrides[ladder]:defaultFormat;
      if(typeof format!=='string'||!Object.hasOwn(formats,format)||(ladder==='individual'?formats[format].doubles:!format.startsWith('gen9vgc'))){
        throw Error('Formato Ranked inválido para '+ladder+'.');
      }
      rules[ladder]=format;
    }
    return {id,name:name.trim(),start,end,formats:rules};
  }).sort((a,b)=>a.start-b.start);
  if(new Set(seasons.map(s=>s.id)).size!==seasons.length||seasons.some((s,i)=>i>0&&seasons[i-1].end>s.start)){
    throw Error('Los identificadores y las fechas de temporadas Ranked deben ser únicos y no solaparse.');
  }
  return seasons;
}

export const initialRating=1000;
export const rankedTiers=[
  {id:'bronze',name:'Bronce',min:800},
  {id:'silver',name:'Plata',min:1100},
  {id:'gold',name:'Oro',min:1400},
  {id:'cobalt',name:'Cobalto',min:1700},
  {id:'master',name:'Maestro',min:2000}
];

export function rankFor(score){
  const {id,name,min}=rankedTiers.findLast(tier=>score>=tier.min)??rankedTiers[0];
  const division=id==='master'?null:['III','II','I'][Math.max(0,Math.floor((score-min)/100))];
  return {id,division,name:division?`${name} ${division}`:name};
}

export function eloChange(left,right,score){
  const expected=1/(1+10**((right-left)/400));
  return Math.max(-left,Math.min(right,Math.round(32*(score-expected))));
}

export const searchRange=elapsed=>Math.min(400,100+50*Math.floor(Math.max(0,elapsed)/10_000));
