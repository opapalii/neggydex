import {formats} from './competitive.mjs';

export const rankedFormats={
  individual:{name:'Individual',defaultFormat:'gen9ou'},
  vgc:{name:'VGC',defaultFormat:'gen9vgc2025regi'}
};

export function rankedSeasons(source='[]') {
  const input=JSON.parse(source);
  if(!Array.isArray(input)||input.length>24)throw Error('RANKED_SEASONS debe contener hasta 24 temporadas.');
  const seasons=input.map(season=>{
    const {id,name,startsAt,endsAt}=season??{};
    const start=Date.parse(startsAt),end=Date.parse(endsAt);
    const utc=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value);
    if(typeof id!=='string'||!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)||typeof name!=='string'||!name.trim()||name.length>60||
      !utc(startsAt)||!utc(endsAt)||!(end>start))throw Error('Temporada Ranked inválida.');
    const rules={};
    for(const [ladder,{defaultFormat}] of Object.entries(rankedFormats)){
      const format=season.formats?.[ladder]??defaultFormat;
      if(!Object.hasOwn(formats,format)||(ladder==='individual'?formats[format].doubles:!format.startsWith('gen9vgc'))){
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
