// Plantel local de nivel 50. El cliente solo elige identificadores de especie.
const starters = [
  [1, 'Bulbasaur', ['grass','poison'], [45,49,49,65,65,45], 'vine-whip', 'Látigo Cepa', 45, 'physical'],
  [4, 'Charmander', ['fire'], [39,52,43,60,50,65], 'ember', 'Ascuas', 40, 'special'],
  [7, 'Squirtle', ['water'], [44,48,65,50,64,43], 'water-gun', 'Pistola Agua', 40, 'special']
];
const roster = starters.map(([id,name]) => ({id,name}));
function makeMon(id) {
  const [,name,types,base,slug,attack,power,category] = starters.find(row => row[0] === id);
  const st = Object.fromEntries(['hp','atk','def','spa','spd','spe'].map((key,i) => [key,base[i]+(i ? 31 : 86)]));
  const move = (slug,n,t,c,p,pp) => ({slug,n,t,c,p,pp,max:pp,a:100,pr:0,crit:0,st:[]});
  const mv = [
    move(slug,attack,types[0],category,power,25),
    move(id===4?'scratch':'tackle',id===4?'Arañazo':'Placaje','normal','physical',40,35)
  ];
  if (id===4) Object.assign(mv[0],{ail:'burn',ailC:10});
  return {id,name,types,lv:50,st,maxHp:st.hp,hp:st.hp,mv,status:null,fainted:false,stg:{atk:0,def:0,spa:0,spd:0,spe:0}};
}
module.exports = {roster,makeMon};
