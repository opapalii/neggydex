import {creditRankedSeason} from './progression-store.mjs';
import {TrainerError} from './trainer-errors.mjs';
import {eloChange,initialRating,rankedFormats,rankedTiers,rankFor} from './ranked-rules.mjs';

const partition=season=>'ranked:'+season;
const ratingId=id=>'rating:'+id;
const initial={rating:initialRating,peak:initialRating,matches:0,wins:0,losses:0,draws:0};
const ladders=Object.keys(rankedFormats);
const parameter=(name,value)=>({name:'@'+name,value});
const operation=(previous,resourceBody)=>previous?
  {operationType:'Replace',id:previous.id,ifMatch:previous._etag,resourceBody}:
  {operationType:'Create',resourceBody};
const conflict=error=>[409,412].includes(Number(error.statusCode??error.code));
const tag=id=>'#'+id.slice(0,8).toUpperCase();
const summary=(stats=initial)=>({...stats,rank:rankFor(stats.rating),peakRank:rankFor(stats.peak)});

function seasonRewards(document){
  const earned=ladders.flatMap(key=>document?.[key]?.matches?[document[key].peak]:[]);
  if(!earned.length)return [];
  const best=rankFor(Math.max(...earned)).id;
  return rankedTiers.slice(0,rankedTiers.findIndex(tier=>tier.id===best)+1).map(tier=>'ranked-'+tier.id);
}

export function createRanked({store,seasons,now}){
  function active(){
    const time=now();
    return seasons.find(season=>season.start<=time&&time<season.end);
  }
  const rating=(season,id)=>store.get(ratingId(id),partition(season));
  return {
    active,
    async score(season,ladder,id){return (await rating(season,id))?.[ladder]?.rating??initialRating},
    async record({season,ladder,id,players,winner,reason,turns,at}){
      const pk=partition(season);
      const ids=players.map(p=>p.id);
      if(ids.length!==2||!ids.every(Boolean)||ids[0]===ids[1]||!ladders.includes(ladder)||![0,1,null].includes(winner)){
        throw Error('Resultado Ranked inválido.');
      }
      for(let attempt=0;attempt<5;attempt++){
        const saved=await store.get(id,pk);
        if(saved){
          if(saved.type!=='ranked-result'||saved.ladder!==ladder||saved.winner!==winner||saved.reason!==reason||
            !ids.every((player,i)=>player===saved.players[i]))throw Error('Resultado Ranked en conflicto.');
          return saved;
        }
        const ratings=await Promise.all(ids.map(player=>rating(season,player)));
        const current=ratings.map(document=>document?.[ladder]??initial);
        const change=eloChange(current[0].rating,current[1].rating,winner===null?0.5:Number(winner===0));
        const entries=current.map((stats,i)=>{
          const after=stats.rating+(i===0?change:-change);
          return {before:stats.rating,after,rank:rankFor(after),previousRank:rankFor(stats.rating)};
        });
        const updated=players.map(({id:player,alias},i)=>{
          const before=current[i];
          const {after}=entries[i];
          const next={...ratings[i],id:ratingId(player),pk,type:'ranked-rating',alias,[ladder]:{
            rating:after,peak:Math.max(before.peak,after),matches:before.matches+1,
            wins:before.wins+Number(winner===i),losses:before.losses+Number(winner!==null&&winner!==i),
            draws:before.draws+Number(winner===null)
          }};
          next.overall=Math.round(ladders.reduce((sum,key)=>sum+(next[key]?.rating??initialRating),0)/ladders.length);
          return operation(ratings[i],next);
        });
        const result={id,pk,type:'ranked-result',ladder,players:ids,winner,reason,turns,at,entries};
        try{
          await store.batch(pk,[operation(null,result),...updated]);
          return result;
        }catch(error){if(!conflict(error))throw error}
      }
      throw new TrainerError(409,'La clasificación cambió. Se reintentará el guardado.');
    },
    async standings(season,ladder,id){
      const score=ladder==='general'?'c.overall':`c.${ladder}.rating`;
      const rows=await store.query({
        query:`SELECT TOP 30 * FROM c WHERE c.type = @type AND IS_DEFINED(${score}) ORDER BY ${score} DESC`,
        parameters:[parameter('type','ranked-rating')]
      },partition(season));
      return rows.map(row=>{
        const player=row.id.slice('rating:'.length);
        const value=ladder==='general'?row.overall:row[ladder].rating;
        return {alias:row.alias,tag:tag(player),self:player===id,rating:value,rank:rankFor(value)};
      });
    },
    async history(season,ladder,id){
      const all=ladder==='general';
      const rows=await store.query({
        query:`SELECT TOP 20 * FROM c WHERE c.type = @type AND ARRAY_CONTAINS(c.players, @player)${all?'':' AND c.ladder = @ladder'} ORDER BY c.at DESC`,
        parameters:[parameter('type','ranked-result'),parameter('player',id),...(all?[]:[parameter('ladder',ladder)])]
      },partition(season));
      return rows.map(({id:match,players,winner,reason,turns,at,entries,ladder:format})=>{
        const index=players.indexOf(id);
        return {id:match,ladder:format,rival:tag(players[1-index]),reason,turns,at,
          outcome:winner===null?'draw':winner===index?'win':'loss',...entries[index]};
      });
    },
    async claim(identity,seasonId){
      const season=seasons.find(item=>item.id===seasonId && item.end<=now());
      if(!season)throw new TrainerError(400,'La temporada aún no está cerrada o no está disponible.');
      const id=identity.account.userId;
      const rewards=seasonRewards(await rating(seasonId,id));
      if(rewards.some(reward=>!Object.hasOwn(identity.stats?.progress?.earned??{},reward))){
        await creditRankedSeason(store,id,rewards,season.end);
      }
      return {rewards};
    },
    async overview(id,seasonId,ladder='individual'){
      if(ladder!=='general'&&!ladders.includes(ladder))throw new TrainerError(400,'Clasificación desconocida.');
      const current=active();
      const season=seasonId?seasons.find(item=>item.id===seasonId):current??seasons.findLast(item=>item.start<=now());
      if(seasonId&&(!season||season.start>now()))throw new TrainerError(404,'Temporada Ranked no disponible.');
      const view={active:current?.id??null,season:season??null,next:seasons.find(item=>item.start>now())??null,
        seasons:seasons.filter(item=>item.start<=now()).reverse(),ladder};
      if(!season)return {...view,ratings:{individual:summary(),vgc:summary()},standings:[],history:[],rewards:[]};
      const [document,standings,history]=await Promise.all([
        rating(season.id,id),this.standings(season.id,ladder,id),this.history(season.id,ladder,id)
      ]);
      return {...view,ratings:Object.fromEntries(ladders.map(key=>[key,summary(document?.[key])])),standings,history,rewards:season.end<=now()?seasonRewards(document):[]};
    }
  };
}
