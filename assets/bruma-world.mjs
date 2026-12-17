// Fauna propia de Bruma. Ninguna clave es un identificador de Pokédex o de Arena.
export const fauna = {
  junco:  {name:'Junco',  element:'Planta', type:'grass', move:'Zarza', speed:46, color:'moss'},
  lumbre: {name:'Lumbre', element:'Fuego',  type:'fire', move:'Ascuas', speed:58, color:'sun'},
  nacar:  {name:'Nácar',  element:'Agua',   type:'water', move:'Oleaje', speed:52, color:'sea'},
  motita: {name:'Motita', element:'Bicho',  type:'bug', move:'Aleteo', speed:42, color:'gold'},
  copo:   {name:'Copo',   element:'Hielo',  type:'ice', move:'Escarcha', speed:54, color:'frost'},
  pizarra:{name:'Pizarra',element:'Roca',   type:'rock', move:'Granizo de roca', speed:40, color:'slate'}
};
export const starters = ['junco','lumbre','nacar'];
export const wild = ['motita','copo','pizarra'];
export const people = [
  {x:5,y:6,id:'nora',name:'Nora'},
  {x:17,y:8,id:'teo',name:'Teo',rival:'motita'},
  {x:27,y:6,id:'sol',name:'Sol',rival:'pizarra'}
];
export const buildings = [{x:2,y:2},{x:7,y:2},{x:4,y:10},{x:26,y:2,tower:true}];
export const directions = {up:[0,-1],left:[-1,0],down:[0,1],right:[1,0]};
export const width=32,height=15;
export function tile(x,y){
  if(x<=0||y<=0||x>=width-1||y>=height-1)return 'tree';
  if(buildings.some(b=>x>=b.x&&x<b.x+3&&y>=b.y&&y<b.y+3))return 'house';
  if(people.some(p=>p.x===x&&p.y===y))return 'npc';
  if(x===12||x===13||y===13&&x>20)return y===7?'bridge':'water';
  if((x===10||x===23)&&y!==7||y===3&&x>14&&x<22||y===11&&x>15&&x<22)return 'tree';
  if(y===7||x===5&&y>=5&&y<11||x===27&&y<8||y===5&&x>=3&&x<=8)return 'path';
  if(x>=14&&x<=22&&y>=4&&y<=10)return 'grass';
  return 'lawn';
}
export const walkable=(x,y)=>['path','bridge','lawn','grass'].includes(tile(x,y));
export function start(key){
  if(!starters.includes(key))throw Error('Elige un compañero del puerto.');
  return {version:1,x:4,y:7,team:[{key,hp:40}],herbs:2,seals:3,teo:false,sol:false,lit:false};
}
export function recover(raw){
  const s=JSON.parse(raw);
  if(s?.version!==1||!Number.isInteger(s.x)||!Number.isInteger(s.y)||!walkable(s.x,s.y)||
    !Array.isArray(s.team)||s.team.length<1||s.team.length>4||
    s.team.some(m=>!m||!Object.hasOwn(fauna,m.key)||typeof m.key!=='string'||!Number.isInteger(m.hp)||m.hp<0||m.hp>40)||
    new Set(s.team.map(m=>m.key)).size!==s.team.length||
    s.team.filter(m=>starters.includes(m.key)).length!==1||!s.team.some(m=>m.hp>0)||
    ![s.teo,s.sol,s.lit].every(b=>typeof b==='boolean')||s.lit&&!s.sol||s.sol&&!s.teo||s.teo&&s.team.length<2||
    ![s.herbs,s.seals].every(n=>Number.isInteger(n)&&n>=0&&n<=9))throw Error('Partida no válida');
  return s;
}
export function step(s,direction){
  const [dx,dy]=directions[direction];
  if(!walkable(s.x+dx,s.y+dy))return false;
  s.x+=dx;s.y+=dy;
  return true;
}
export function nearby(s){
  const close=(x,y)=>Math.abs(x-s.x)+Math.abs(y-s.y)<=1;
  return close(27,4)?{id:'beacon',name:'Faro'}:people.find(p=>close(p.x,p.y));
}
export function objective(s){
  return s.lit?(s.team.length===4?'Has devuelto la luz al puerto y reunido a toda la fauna de la ruta.':'El faro guía de nuevo a los barcos. Completa tu colección.'):
    s.sol?'Sube al faro y enciende su luz frente a la puerta.':
    s.teo?'Sigue al este y desafía a Sol, junto al faro.':
    s.team.length>1?'Reta a Teo en el sendero al este del puente.':
    'Cruza el puente al este. Busca en la hierba y captura un compañero.';
}
export function rest(s){
  s.team.forEach(m=>m.hp=40);
  s.herbs=Math.max(2,s.herbs);s.seals=3;
}
export function heal(s,i){
  const m=s.team[i];
  if(!m||m.hp===40||!s.herbs)return false;
  s.herbs--;m.hp=Math.min(40,m.hp+20);
  return true;
}
export function canCapture(s,key,hp,max){
  return wild.includes(key)&&s.seals>0&&hp>0&&hp*2<=max&&!s.team.some(m=>m.key===key);
}
export function encounter(s,random=Math.random){
  const missing=wild.filter(key=>!s.team.some(m=>m.key===key));
  const pool=missing.length?missing:wild;
  return pool[Math.floor(random()*pool.length)];
}

// Se usa una instancia local del motor de práctica. Solo se guardan los PS tras cerrar el duelo.
export function duel(s,key,trainer,engine,rng=Math.random){
  const {createBattleEngine,battleRecorder,battleMon,battleMove}=engine;
  function actor(key,hp,level){
    const f=fauna[key];
    const stats=['hp','attack','defense','special-attack','special-defense','speed']
      .map(name=>({stat:{name},base_stat:name==='speed'?f.speed:50}));
    const move=(name,type,power)=>battleMove('bruma-'+type,name,{
      type:{name:type},damage_class:{name:'physical'},power,accuracy:100,pp:30
    });
    const mon=battleMon(0,key,f.name,[f.type],{stats},[
      move('Toque','normal',32),move(f.move,f.type,44)
    ],null,null,level);
    mon.maxHp=40;mon.hp=hp;mon.fainted=!hp;
    return mon;
  }
  const party=s.team.map(m=>actor(m.key,m.hp,18));
  const state={p:{team:party,i:party.findIndex(m=>m.hp)},a:{team:[actor(key,40,trainer?17:8)],i:0},turn:0};
  const events=[];
  const battle=createBattleEngine(state,battleRecorder(state,events),rng);
  const foe=state.a.team[0];
  return {state,foe,trainer,events,
    async act(t,i){
      events.length=0;
      const choice={t,i,slot:'p'};
      if(battle.required('p').length)return battle.replace([choice],[]);
      const available=foe.mv.map((_,j)=>j).filter(j=>battle.canChoose('a',j));
      return battle.turn(choice,{t:'move',i:available.length?available[Math.floor(rng()*available.length)]:-1});
    },
    capture(){
      if(trainer||state.over||state.busy||battle.required('p').length||!canCapture(s,key,foe.hp,foe.maxHp))return false;
      s.seals--;s.team.push({key,hp:foe.hp});state.over='capture';return true;
    },
    finish(){
      party.forEach((m,i)=>s.team[i].hp=m.hp);
      if(!s.team.some(m=>m.hp)){
        rest(s);s.x=4;s.y=7;return 'Nora te ha llevado al puerto. Tu equipo se ha recuperado.';
      }
      if(state.over==='capture')return foe.name+' se une al equipo. Puedes curarlo con hierbas.';
      if(state.over!=='p')return 'Te retiras del duelo.';
      if(trainer)s[trainer.id]=true;
      if(s.herbs===9)return 'Victoria. La bolsa de hierbas está llena.';
      s.herbs++;
      return 'Victoria. Has encontrado una hierba en el camino.';
    }
  };
}
