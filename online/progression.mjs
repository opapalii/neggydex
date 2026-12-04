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
