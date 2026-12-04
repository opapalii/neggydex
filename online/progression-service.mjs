import {randomUUID} from 'node:crypto';
import {experienceFor,levelInfo,progressState,unlockAchievements} from './progression.mjs';
import {creditMatch,saveActivity} from './progression-store.mjs';

export function createProgression({store,accounts,now}){
  const tickets=new Map();
  const project=state=>({...state,...levelInfo(experienceFor(state))});
  return {
    read(identity){
      const state=progressState(identity.stats);
      unlockAchievements(state,now(),identity.account.userId===process.env.TRAINER_FOUNDER_ID);
      return project(state);
    },
    async save(identity,body){
      return project(await saveActivity(store,identity.account.userId,body.activity,now()));
    },
    ticket(identity){
      const time=now();
      for(const [key,value] of tickets)if(value.expires<=time || value.session===identity.session.id)tickets.delete(key);
      if(tickets.size>=256)tickets.delete(tickets.keys().next().value);
      const ticket=randomUUID();
      tickets.set(ticket,{session:identity.session.id,expires:time+45_000});
      return ticket;
    },
    consume(ticket){
      const value=tickets.get(ticket);
      tickets.delete(ticket);
      if(value?.expires>now())return accounts.battleIdentity(value.session);
    },
    async verify(identity){
      return identity&&await accounts.battleIdentity(identity.session.id);
    },
    async credit(identity,rival,matchId,won){
      return project(await creditMatch(store,identity.account.userId,rival.account.userId,matchId,won,now()));
    }
  };
}
