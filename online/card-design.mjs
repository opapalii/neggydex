const avatarGroups = [
  {region: 'Hoenn', gen: 6, artist: 'Brumirage', entries: [
    ['may-contest', 'Aura', 'Protagonista'], ['brendan-contest', 'Bruno', 'Protagonista'],
    ['tateandliza-gen6', 'Vito y Leti', 'Líderes de gimnasio'], ['phoebe-gen6', 'Fátima', 'Alto Mando'],
    ['lisia', 'Ariana', 'Coordinadora'], ['archie-gen6', 'Aquiles', 'Equipo Aqua']
  ]},
  {region: 'Kanto', gen: 7, artist: 'Brumirage', entries: [
    ['chase', 'Chase', 'Protagonista'], ['elaine', 'Elaine', 'Protagonista'],
    ['koga-lgpe', 'Koga', 'Líder de gimnasio'], ['agatha-lgpe', 'Agatha', 'Alto Mando'], ['lorelei-lgpe', 'Lorelei', 'Alto Mando']
  ]},
  {region: 'Kalos', gen: 6, artist: 'Brumirage', entries: [['calem', 'Kalm', 'Protagonista']]},
  {region: 'Alola', gen: 7, artist: 'Beliot419', entries: [
    ['acerola','Zarala','Alto Mando'], ['lana','Nereida','Capitana'], ['kiawe','Kiawe','Capitán'], ['mallow','Lulú','Capitana'], ['mina','Rika','Capitana'], ['hau','Tilo','Rival'], ['lillie','Lylia','Compañera'], ['kahili','Kahili','Alto Mando'], ['olivia','Mayla','Kahuna'], ['kukui','Kukui','Profesor'], ['nanu','Denio','Kahuna'], ['hapu','Hela','Kahuna'], ['selene', 'Selene', 'Protagonista'], ['elio', 'Elio', 'Protagonista'],
    ['red-gen7', 'Rojo', 'Campeón'], ['blue-gen7', 'Azul', 'Campeón'],
    ['youngster-gen7', 'Joven', 'Clase de entrenador'], ['lass-gen7', 'Chica', 'Clase de entrenador'],
    ['hiker-gen7', 'Montañero', 'Clase de entrenador'], ['beauty-gen7', 'Modelo', 'Clase de entrenador'],
    ['pokemonbreeder-gen7', 'Criapokémon', 'Clase de entrenador'], ['aetheremployeef', 'Empleada Aether', 'Clase de entrenador']
  ]},
  {region: 'Galar', gen: 8, artist: 'Brumirage', entries: [
    ['leon-tower', 'Lionel', 'Campeón'], ['nessa', 'Cathy', 'Líder de gimnasio'], ['raihan', 'Roy', 'Líder de gimnasio'],
    ['victor-dojo', 'Victor', 'Protagonista'], ['hop', 'Paul', 'Rival'], ['sonia', 'Sonia', 'Investigadora'],
    ['magnolia', 'Magnolia', 'Profesora'], ['peony', 'Peony', 'Campeón']
  ]},
  {region: 'Hisui', gen: 8, artist: 'Brumirage', entries: [
    ['akari', 'Kira', 'Protagonista'], ['rei', 'Luka', 'Protagonista'], ['adaman', 'Adamas', 'Clan Diamante'],
    ['mai', 'Mai', 'Guardiana'], ['arezu', 'Arezu', 'Guardiana'], ['lian', 'Lian', 'Guardián'],
    ['cogita', 'Cogita', 'Erudita'], ['calaba', 'Calaba', 'Guardiana']
  ]},
  {region: 'Paldea', gen: 9, artist: 'Brumirage', entries: [
    ['sada-ai', 'IA de Albora', 'Profesora'], ['turo-ai', 'IA de Turo', 'Profesor']
  ]}
];
export const avatars = avatarGroups.flatMap(({region, gen, artist, entries}) =>
  entries.map(([id, name, role]) => ({id, name, role, region, gen, artist})));

export const scenes = ['pradera','costa','ciudad','caldera','hielo','umbria','estadio','litoral','arboleda','cueva','nocturno'];
export const palettes = {aurora:['#153a49','#63dfbb'],ocaso:['#72285d','#ffae72'],abismo:['#102138','#387cb0'],dunas:['#aa592f','#f4dd9e'],bosque:['#0b382e','#57ad72'],glaciar:['#334994','#d7ffff'],magma:['#4b1620','#ff793f'],neon:['#331748','#d47eff'],solar:['#944720','#ffdc56'],lunar:['#151c38','#9199cf'],coral:['#713455','#fdaca0'],menta:['#20535b','#9af3ce']};
export const backgrounds=[...scenes,...Object.keys(palettes)];
import {cardForms} from './card-forms.mjs';
export const forms=cardForms;
export const designOptions={
  trainer:avatars.map(a=>a.id),layout:['Liga','Campo','Pasaporte'],background:backgrounds,banner:backgrounds,
  frame:['Simple','Doble','Esquinas'],pattern:['Liso','Rayas','Puntos'],title:['Entrenador','Explorador','Estratega','Coleccionista'],
  sticker:['Ninguna','Estrella','Rayo','Diamante'],trainerScale:[-1,0,1],scale:[1,2,3],facing:['Izquierda','Derecha']
};
export const defaultDesign={trainer:'selene',layout:'Liga',background:'estadio',banner:'pradera',frame:'Doble',pattern:'Liso',title:'Entrenador',sticker:'Ninguna',trainerScale:0,trainerX:90,trainerY:100,scale:2,facing:'Izquierda',x:30,y:85,color:'#533786',shiny:false,holo:false,form:0};
export function validDesign(d,species){
  if(!d || typeof d!=='object' || Array.isArray(d) || Object.keys(d).length!==Object.keys(defaultDesign).length)return false;
  return Object.entries(designOptions).every(([k,values])=>values.includes(d[k])) &&
    [d.x,d.y,d.trainerX,d.trainerY].every(n=>Number.isInteger(n)&&n>=0&&n<=100) &&
    typeof d.color==='string' && /^#[0-9a-f]{6}$/i.test(d.color) &&
    typeof d.shiny==='boolean' && typeof d.holo==='boolean' &&
    (d.form===0||(Number.isInteger(d.form)&&Object.hasOwn(forms[species]||{},d.form)));
}
export function sceneUrl(id){
  if(!scenes.includes(id))return '';
  if(['arboleda','cueva','nocturno'].includes(id))return 'assets/marea/'+(id==='arboleda'?'bosque':id)+'.svg';
  return ['estadio','litoral'].includes(id)?'assets/'+(id==='litoral'?'costa':id)+'.png':'assets/marea/'+id+'.webp';
}
