import {randomUUID} from 'node:crypto';
import {equippedRewards,experienceFor,levelInfo,progressState,unlockAchievements} from './progression.mjs';
import {equipReward,saveActivity} from './progression-store.mjs';
import {TrainerError} from './trainer-errors.mjs';

export function createProgression({store,accounts,now}){
  const tickets=new Map();
  const founder=id=>id===process.env.TRAINER_FOUNDER_ID;
  const project=(state,id)=>({...state,equipped:equippedRewards(state,founder(id)),...levelInfo(experienceFor(state))});
  return {
    read(identity){
      const state=progressState(identity.stats);
      unlockAchievements(state,now(),identity.account.userId===process.env.TRAINER_FOUNDER_ID);
      if(!founder(identity.account.userId))delete state.earned.dev;
      return project(state,identity.account.userId);
    },
    async save(identity,body){
      const [action]=Object.keys(body);
      if(Object.keys(body).length!==1||!['activity','equip'].includes(action)||
        action==='equip'&&(!body.equip||Object.keys(body.equip).length!==2)){
        throw new TrainerError(400,'La actualización de progresión no es válida.');
      }
      const id=identity.account.userId;
      const state=Object.hasOwn(body,'equip')
        ?await equipReward(store,id,body.equip?.kind,body.equip?.id,now())
        :await saveActivity(store,id,body.activity,now());
      if(!founder(id))delete state.earned.dev;
      return project(state,id);
    },
    ticket(identity){
      const time=now();
      for(const [key,value] of tickets)if(value.expires<=time || value.session===identity.session.id)tickets.delete(key);
      if(tickets.size>=256)tickets.delete(tickets.keys().next().value);
      const ticket=randomUUID();
      tickets.set(ticket,{session:identity.session.id,expires:time+45_000});
      return ticket;
    },
    async consume(ticket){
      const value=tickets.get(ticket);
      tickets.delete(ticket);
      if(!(value?.expires>now()))return null;
      const identity=await accounts.battleIdentity(value.session);
      if(!identity)return null;
      const [stats,profile]=await Promise.all([
        store.get('stats',identity.account.userId),store.get('profile',identity.account.userId)
      ]);
      const equipped=equippedRewards(progressState(stats),founder(identity.account.userId));
      return {accountId:identity.account.userId,session:{id:identity.session.id},presentation:{title:equipped.title,style:equipped.intro,trainer:profile?.design?.trainer}};
    },
    async verify(identity){
      return identity&&await accounts.battleIdentity(identity.session.id);
    }
  };
}
