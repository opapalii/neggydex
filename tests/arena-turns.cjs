const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

function doubles(){
  const html=readFileSync('index.html','utf8');
  const ai=html.slice(html.indexOf('const B='),html.indexOf('const BD='));
  return runInNewContext(readFileSync('battle.js','utf8')+ai+`
    const cache={},FC={};
    const BE=createBattleEngine(B,new Proxy({},{get:()=>async()=>{}}),()=>.6);
    B.format='doubles';
    for(const side of ['p','a']){
      B[side].j=1;
      B[side].team=Array.from({length:4},(_,i)=>({
        name:side+i,types:['normal'],lv:50,hp:160,maxHp:160,stg:zeroStages(),
        st:{hp:160,atk:110,def:90,spa:110,spd:90,spe:100},mv:[]
      }));
    }
    ({B,BE,BAI})
  `,{crypto});
}
const move={slug:'make-it-rain',n:'Make It Rain',t:'steel',p:120,a:100,pp:5,
  pr:0,c:'special',crit:0,st:[['special-attack',-1]],tg:'all-opponents'};

test('a spread move applies its self drop once after hitting all available targets',async()=>{
  const {BE}=doubles();
  await BE.exec('p',{...move});
  assert.equal(BE.act('a').hp,BE.act('a2').hp);
  assert.equal(BE.act('p').stg.spa,-1);
  BE.act('a').protected=BE.act('a2').protected=true;
  await BE.exec('p',{...move});
  assert.equal(BE.act('p').stg.spa,-1);
});

test('when both sides lose all active Pokémon the CPU can still send distinct reserves',()=>{
  const {BE,BAI}=doubles();
  for(const slot of ['p','p2','a','a2'])Object.assign(BE.act(slot),{hp:0,fainted:true});
  const choices=BAI.actions(['a','a2'],'hard',true);
  assert.deepEqual(Array.from(choices,c=>c.i).sort(),[2,3]);
});
