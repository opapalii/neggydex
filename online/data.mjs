import battle from '../battle.js';
import {prepareTeam} from '../lan/teams.mjs';

const {battleMove,battleItem,battleMon,battleMega,COMP,TYPE_ITEMS,EXCL,STATUS_OK,MEGA_IDS}=battle;
const LV=50;
const pretty=value=>value.replace(/-/g,' ');
const keyOf=value=>value.replace(/[^a-z0-9]/g,'');
const moveName=(data,slug)=>data.names?.find(entry=>entry.language.name==='es')?.name||pretty(slug);

export function createTeamLoader(fetchData=fetch) {
  const cache=new Map();
  function load(path,normalize) {
    if(cache.has(path)) return cache.get(path);
    const result=(async()=>{
      const res=await fetchData('https://pokeapi.co/api/v2/'+path,{signal:AbortSignal.timeout(6000),redirect:'error'});
      if(!res.ok) throw Error('Datos no disponibles.');
      return normalize(await res.json());
    })().catch(error=>{
      if(cache.get(path)===result) cache.delete(path);
      throw error;
    });
    if(cache.size>=512) cache.delete(cache.keys().next().value);
    cache.set(path,result);
    return result;
  }

  const pokemon=id=>load('pokemon/'+id,({id,name,is_default,species,types,stats,abilities})=>({id,name,is_default,species,types,stats,abilities}));
  const move=slug=>load('move/'+slug,data=>{
    if(data.name!==slug || !Object.hasOwn(TYPE_ITEMS,data.type.name) ||
       !['physical','special','status'].includes(data.damage_class.name)) throw Error('Movimiento no válido.');
    return battleMove(slug,moveName(data,slug),data);
  });

  return team=>prepareTeam(team,{
    species:id=>id>=1 && id<=1025,
    excluded:EXCL,
    allowedStatus:STATUS_OK,
    async heldItem(k,id) {
      if(k.startsWith('type:')) return Object.hasOwn(TYPE_ITEMS,k.slice(5));
      if(!k.startsWith('mega:')) return COMP.some(([key])=>key===k);
      const form=k.slice(5);
      if(id===890) return form==='eternatus-eternamax';
      if(!MEGA_IDS.has(id)) return false;
      const base=await pokemon(id);
      return ['-mega','-mega-x','-mega-y','-mega-z'].some(suffix=>form===base.name+suffix);
    },
    async makeMon(id,slugs,held) {
      const d=await pokemon(id);
      if(d.id!==id || !d.is_default) throw Error('Especie no válida.');
      const types=d.types.map(t=>t.type.name);
      const moves=await Promise.all(slugs.map(move));
      const key=keyOf(d.name), name=pretty(d.name);
      const item=battleItem(held,form=>{
        if(form==='eternatus-eternamax') return 'Eternamax';
        const variant=form.match(/-mega-([xyz])$/)?.[1];
        return name+'ita'+(variant?' '+variant.toUpperCase():'');
      });
      let mega=null;
      if(item?.kind==='stone') {
        const form=await pokemon(item.form);
        if(form.name!==item.form || form.species.name!==d.species.name) throw Error('Forma no válida.');
        const suffix=item.form.slice(d.name.length+1);
        mega=battleMega(form,item.form,name+' '+pretty(suffix),key+'-'+keyOf(suffix),LV);
      }
      return battleMon(id,key,name,types,d,moves,item,mega,LV);
    }
  });
}
