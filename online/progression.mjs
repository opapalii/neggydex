export const games=['w','g','e','z','c','s','t','r','memory'];
const features=['calc','team','games','battle'];
const practice=['singles','doubles','competitive'];
const eventPattern=new RegExp('^(?:game:(?:'+games.join('|')+'):[123]|visit:(?:'+features.join('|')+')|practice:(?:'+practice.join('|')+'):(?:win|play)|team:save)$');

export function validActivity(key){
  return typeof key==='string' && key.length<=32 &&
    (/^dex:[1-9][0-9]{0,3}$/.test(key)&&Number(key.slice(4))<=1025 || eventPattern.test(key));
}

export function progressState(stats){
  const progress=stats?.progress??{};
  return {activity:progress.activity??{},earned:progress.earned??{},equipped:progress.equipped??{},
    verified:progress.verified??{matches:0,wins:0,rivals:0,rivalWins:0}};
}

export function activityStats(state){
  const keys=Object.keys(state.activity);
  const count=prefix=>keys.filter(key=>key.startsWith(prefix)).length;
  return {discoveries:count('dex:'),records:count('game:'),typeRecords:count('game:t:'),
    practice:keys.filter(key=>key.startsWith('practice:')&&key.endsWith(':play')).length,
    practiceWins:keys.filter(key=>key.startsWith('practice:')&&key.endsWith(':win')).length,
    teams:count('team:'),features:count('visit:')};
}

export function levelInfo(experience){
  const level=1+Math.floor(Math.sqrt(experience/50));
  const start=50*(level-1)**2,end=50*level**2;
  return {level,experience,into:experience-start,next:end-start};
}

export function experienceFor(state){
  const a=activityStats(state);
  return a.discoveries*3+a.records*24+a.practice*20+a.practiceWins*30+a.teams*20+
    state.verified.rivals*45+state.verified.rivalWins*55;
}

export const achievements=[
  {id:'route',group:'Pokédex',icon:'◈',name:'Explorador Pokémon',description:'Descubre especies distintas abriendo sus fichas.',metric:'discoveries',goal:12,rarity:'Común'},
  {id:'collection',group:'Pokédex',icon:'✦',name:'Coleccionista',description:'Amplía tu registro de especies descubiertas.',metric:'discoveries',goal:60,rarity:'Épico'},
  {id:'strategy',group:'Construcción de equipos',icon:'⬢',name:'Estratega',description:'Guarda un equipo que contenga al menos un Pokémon.',metric:'teams',goal:1,rarity:'Común'},
  {id:'practice',group:'Combate',icon:'⟐',name:'Pulso de combate',description:'Gana un combate de práctica.',metric:'practiceWins',goal:1,rarity:'Raro'},
  {id:'types',group:'Minijuegos',icon:'✧',name:'Maestro de tipos',description:'Alcanza tres marcas del Laboratorio de tipos con una racha de ocho aciertos.',metric:'typeRecords',goal:3,rarity:'Épico'},
  {id:'arcade',group:'Minijuegos',icon:'✷',name:'Maestro del Arcade',description:'Consigue ocho marcas entre los minijuegos.',metric:'records',goal:8,rarity:'Épico'},
  {id:'console',group:'Exploración',icon:'▪',name:'Bitácora de viaje',description:'Visita la calculadora, el constructor, la arena y Arcade.',metric:'features',goal:4,rarity:'Común'},
  {id:'specialist',group:'Competición',icon:'⬟',name:'Especialista competitivo',description:'Completa combates Online competitivos con tres rivales distintos y cuenta activa.',metric:'rivals',goal:3,rarity:'Raro',verified:true},
  {id:'champion',group:'Competición',icon:'✹',name:'Campeón de la Liga',description:'Gana contra cinco rivales distintos en Online competitivo con cuenta activa.',metric:'rivalWins',goal:5,rarity:'Legendario',verified:true},
  ...[
    ['bronze','Bronce','◈','Común'],['silver','Plata','⟐','Raro'],['gold','Oro','⬢','Épico'],
    ['cobalt','Cobalto','✦','Épico'],['master','Maestro','✷','Legendario']
  ].map(([tier,label,icon,rarity])=>({id:'ranked-'+tier,group:'Ranked',icon,name:'Emblema '+label,
    description:'Alcanza '+label+' en una temporada Ranked cerrada.',rarity,verified:true})),
  {id:'dev',group:'Liga',icon:'⌁',name:'DEV',description:'Título del fundador de NeggyDex.',metric:'founder',goal:1,rarity:'Exclusivo',verified:true}
];

export function achievementStats(state,founder=false){
  return {...activityStats(state),...state.verified,founder:Number(founder)};
}

export function unlockAchievements(state,now,founder=false){
  const values=achievementStats(state,founder);
  for(const a of achievements){
    if(a.metric && values[a.metric]>=a.goal && !Object.hasOwn(state.earned,a.id))state.earned[a.id]=now;
  }
}

export const cosmetics=[
  {id:'route-frame',kind:'frame',name:'Marco de ruta',unlock:'route'},
  {id:'blueprint-card',kind:'card',name:'Tarjeta de estrategia',unlock:'strategy'},
  {id:'type-badge',kind:'badge',name:'Insignia del prisma',unlock:'types'},
  {id:'field-banner',kind:'background',name:'Fondo Bosque',unlock:'collection'},
  {id:'league-intro',kind:'intro',name:'Entrada de la Liga',unlock:'specialist'},
  {id:'arcade-victory',kind:'victory',name:'Destellos de Arcade',unlock:'arcade'},
  {id:'ranked-bronze-badge',kind:'badge',name:'Insignia de Bronce',unlock:'ranked-bronze'},
  {id:'ranked-silver-frame',kind:'frame',name:'Marco de Plata',unlock:'ranked-silver'},
  {id:'ranked-gold-frame',kind:'frame',name:'Marco de Oro',unlock:'ranked-gold'},
  {id:'ranked-cobalt-banner',kind:'background',name:'Fondo Cobalto',unlock:'ranked-cobalt'},
  {id:'ranked-master-victory',kind:'victory',name:'Destello Maestro',unlock:'ranked-master'}
];

export function owns(state,kind,id,founder=false){
  if(kind==='title')return id==='dev'?founder:
    achievements.some(a=>a.id===id)&&Object.hasOwn(state.earned,id);
  const reward=cosmetics.find(r=>r.id===id&&r.kind===kind);
  return !!reward&&Object.hasOwn(state.earned,reward.unlock);
}

export function equippedRewards(state,founder=false){
  return Object.fromEntries(Object.entries(state.equipped).filter(([kind,id])=>owns(state,kind,id,founder)));
}
