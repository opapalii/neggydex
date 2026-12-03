import {TrainerError} from './trainer-errors.mjs';

export const LIBRARY_LIMIT=96*1024;
const types=new Set('normal fire water electric grass ice fighting poison ground flying psychic bug rock ghost dragon dark steel fairy'.split(' '));
const slug=value=>typeof value==='string'&&/^[a-z0-9-]{1,80}$/.test(value);
const label=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\x00-\x1f]/.test(value);
const species=id=>Number.isInteger(id)&&id>=1&&id<=1025;
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const conflict=()=>new TrainerError(409,'Hay cambios guardados en otro dispositivo.');
const ifMatch=document=>document._etag?{accessCondition:{type:'IfMatch',condition:document._etag}}:undefined;

function validMember(member) {
  return member===null||(record(member)&&species(member.id)&&Array.isArray(member.mv)&&member.mv.length<=4&&
    member.mv.every(move=>record(move)&&slug(move.slug)&&label(move.n,100)&&types.has(move.t)&&
      ['physical','special','status'].includes(move.c)));
}

function validTeam(team) {
  return record(team)&&typeof team.id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(team.id)&&label(team.name,80)&&
    Array.isArray(team.m)&&team.m.length===6&&team.m.every(validMember)&&Buffer.byteLength(JSON.stringify(team))<=4096;
}

export function readLibrary(account,profile) {
  return account.library??{version:0,favorites:profile?.favorites??[],teams:[]};
}

export async function writeLibrary(store,account,payload) {
  const {version,favorites,teams}=payload;
  const safeFavorites=Array.isArray(favorites)?[...new Set(favorites)]:null;
  if(!Number.isSafeInteger(version)||version<0||!safeFavorites||favorites.length>1025||
    !safeFavorites.every(species)||!Array.isArray(teams)||teams.length>20||
    !teams.every(validTeam)||new Set(teams.map(team=>team.id)).size!==teams.length) {
    throw new TrainerError(400,'Revisa el formato y los límites de favoritos y equipos.');
  }
  // Existing game settings travel with each member. Only core fields are read by the current UI.
  const next={version:version+1,favorites:safeFavorites.sort((a,b)=>a-b),teams};
  if(Buffer.byteLength(JSON.stringify(next))>LIBRARY_LIMIT)throw new TrainerError(413,'Los equipos superan el espacio disponible.');
  if((account.library?.version??0)!==version)throw conflict();
  try {await store.replace({...account,library:next},ifMatch(account))}
  catch(cause){
    if([404,409,412].includes(Number(cause.statusCode??cause.code)))throw conflict();
    throw cause;
  }
  return next;
}
