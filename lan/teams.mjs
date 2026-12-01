export async function prepareTeam(team,{species,excluded,allowedStatus,heldItem,makeMon}) {
  if(!Array.isArray(team) || !team.length || team.length>6) {
    throw Error('Añade entre uno y seis Pokémon con movimientos.');
  }
  for(const slot of team) {
    if(!slot || !Number.isInteger(slot.id) || !species(slot.id)) throw Error('Especie no válida.');
    const {moves,item}=slot;
    if(!Array.isArray(moves) || !moves.length || moves.length>4 || new Set(moves).size!==moves.length ||
       moves.some(m=>typeof m!=='string' || !/^(?=.*[a-z])[a-z0-9-]{1,60}$/.test(m) || excluded.has(m))) {
      throw Error('Elige entre uno y cuatro movimientos válidos por Pokémon.');
    }
    if(item!=null && (typeof item!=='string' || !/^[a-z0-9:-]{1,64}$/.test(item))) throw Error('Objeto no válido.');
  }
  return Promise.all(team.map(async({id,moves,item})=>{
    if(item!=null && !await heldItem(item,id)) throw Error('Objeto no válido para ese Pokémon.');
    let mon;
    try {mon=await makeMon(id,moves,item)}
    catch {throw Error('No se pudo cargar el equipo. Revísalo y comprueba la conexión con PokeAPI.')}
    if(item?.startsWith('mega:') && !mon.mega) throw Error('No se pudo cargar la forma Mega.');
    if(mon.mv.some(m=>m.c==='status'?!allowedStatus.has(m.slug):!(m.p>0))) {
      throw Error('El equipo incluye un movimiento que la arena no admite.');
    }
    return mon;
  }));
}
