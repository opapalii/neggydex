const {once}=require('node:events');
const {MemoryStore}=require('./memory-store.cjs');
const password='campo-seguro-ranked';
const start=Date.parse('2026-01-01T00:00:00Z');
const close=Date.parse('2026-04-01T00:00:00Z');
const schedule=[{id:'circuito',name:'Circuito Cobalto',startsAt:'2026-01-01T00:00:00Z',endsAt:'2026-04-01T00:00:00Z',
  formats:{individual:'gen9bssregi'}}];
const individual=[
  [445,'earthquake'],[51,'earthquake'],[450,'earthquake']
].map(([id,move])=>({id,moves:[move],evs:{atk:252}}));
const quiet=[129,349,298].map(id=>({id,moves:['splash']}));
const vgc=[
  [6,'heat-wave'],[25,'thunderbolt'],[130,'waterfall'],[3,'giga-drain'],[149,'dragon-claw'],[59,'flare-blitz']
].map(([id,slug])=>({id,moves:[slug,'protect']}));
const names={3:'venusaur',6:'charizard',25:'pikachu',59:'arcanine',130:'gyarados',149:'dragonite',
  445:'garchomp',51:'dugtrio',450:'hippowdon',129:'magikarp',349:'feebas',298:'azurill'};

async function setup(t,options={}){
  const [{createOnlineServer},{createTrainerAccounts}]=await Promise.all([
    import('../../online/server.mjs'),import('../../online/accounts.mjs')
  ]);
  const store=options.trainerStore??new MemoryStore();
  const accounts=createTrainerAccounts({store,registrationEnabled:true});
  const {users=['Costa','Sierra'],...serverOptions}=options;
  const trainers=await Promise.all(users.map(name=>accounts.register(name,password)));
  const server=createOnlineServer({trainerEnabled:true,trainerStore:store,rankedSchedule:JSON.stringify(schedule),
    trustHttpsProxy:true,now:()=>start+86400_000,reconnectTTL:600,...serverOptions});
  server.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const root='http://127.0.0.1:'+server.address().port;
  const request=(path,trainer,method='GET',body)=>fetch(root+'/api/trainer/'+path,{
    method,headers:{'X-Forwarded-Proto':'https',...(trainer?{Authorization:'Bearer '+trainer.session.token}:{}),
      ...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})
  });
  return {root,store,trainers,request,server};
}
module.exports={setup,schedule,start,close,individual,quiet,vgc,names,password};
