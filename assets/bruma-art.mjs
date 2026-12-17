import {buildings,fauna,people,tile,width,height} from './bruma-world.mjs';

const ink='#23374a',light='#fff8d6',shade='#5eab77',leaf='#287262',green='#88c86d',sun='#fbcb68';
const colors={moss:'#54bb7b',sea:'#53bbd9',sun:'#f47351',gold:sun,frost:'#a4eff1',slate:'#928ab2'};
const faces={
  junco:['...gg....g..','....gg..gg..','.....gggg...','...ggggggg..','..gghgggggg.','.gggkgkkgkg.','.gggkggggkg.','..gggwwwwg..','..ggwwwwwg..','..gggggggg..','..kk....kk..'],
  nacar:['......ww....','....wwhhw...','...whhhhw...','..whhhwwww..','..wggggggw..','..ggkggkgg..','.gggkggkggg.','.ggwwwwwwgg.','..ggwggwgg..','..gggggggg..','.gg..gg..gg.'],
  lumbre:['....g..g....','..g.gggg.g..','..ggghhggg..','...ghhhhgg..','..ggggggg...','..ggkggkgg..','..ggkggkgg.g','..ggghhggggg','...ghhhhggg.','...ggggggg..','...kk...kk..'],
  motita:['.w..k..k..w.','wwh..kk..hww','wwwhgggghwww','hhgggggggghh','.hggkggkggh.','...gggggg...','.wwggwwggww.','.whhgggghhw.','..w.k..k.w..'],
  copo:['.h...h...h..','..h..h..h...','...gghgg....','..gggggggg..','.ggwkggkwgg.','hggwkggkwggh','.ggggwwgggg.','..gggggggg..','....w..w....'],
  pizarra:['...ggg......','..ghhhggg...','..ghgggghgg.','.ghgggggggg.','.ggkggggkgg.','.gggkggkggg.','gggggggggggg','gggkkggkkggg','..gggggggg..','..kk....kk..']
};
function pixel(ctx,x,y,w,h,color){
  ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
}
function face(ctx,key,x,y){
  const pattern=faces[key],palette={g:colors[fauna[key].color],k:ink,h:sun,w:light};
  const each=fn=>pattern.forEach((row,j)=>[...row].forEach((ch,i)=>{if(ch!=='.')fn(x+i,y+j,palette[ch])}));
  each((a,b)=>{pixel(ctx,a-1,b,3,1,ink);pixel(ctx,a,b-1,1,3,ink)});
  each((a,b,c)=>pixel(ctx,a,b,1,1,c));
}
export function portrait(key){
  const canvas=document.createElement('canvas');
  canvas.width=16;canvas.height=15;canvas.setAttribute('aria-hidden','true');
  face(canvas.getContext('2d'),key,2,2);
  return canvas;
}
function person(c,x,y,cap,player){
  const r=(...args)=>pixel(c,...args);
  r(x+4,y+14,9,2,leaf);r(x+5,y+7,7,8,ink);r(x+8,y+13,1,2,green);
  r(x+4,y+8,9,4,ink);r(x+5,y+9,7,2,cap);r(x+7,y+9,2,4,light);
  r(x+4,y+2,9,6,ink);r(x+5,y+4,7,4,'#ffcb94');
  r(x+6,y+5,1,2,ink);r(x+10,y+5,1,2,ink);r(x+5,y,7,3,ink);
  r(x+6,y+1,5,2,cap);r(x+4,y+3,9,1,cap);
  if(player){r(x+7,y-5,3,1,light);r(x+8,y-4,1,1,light)}
}
function cabin(c,x,y,tower,lit){
  const r=(a,b,w,h,color)=>pixel(c,x+a,y+b,w,h,color);
  if(tower){
    r(9,43,32,5,shade);r(13,10,22,36,ink);r(16,12,16,32,light);
    r(16,27,16,7,'#ce5350');r(9,13,30,4,ink);
    r(13,1,22,12,ink);r(16,3,16,9,lit?sun:'#6996a2');r(23,3,2,9,ink);
    for(let i=0;i<5;i++)r(9+i*3,1-i*2,30-i*6,2,'#b8444e');
    r(21,36,7,10,ink);r(23,38,3,8,'#84454b');return;
  }
  r(4,41,42,7,shade);r(4,16,40,28,ink);r(6,23,36,19,'#e59c5b');r(7,28,34,13,'#ffe3a6');
  for(const a of [9,32]){
    r(a,29,7,8,ink);r(a+1,30,5,5,'#77c5d2');r(a+3,30,1,5,light);r(a-1,37,9,2,'#b2563e');
  }
  r(19,28,10,16,ink);r(21,30,6,13,'#925052');r(25,36,1,2,sun);
  r(33,2,6,14,ink);r(34,3,4,9,'#b95046');
  for(let i=0;i<10;i++){
    r(10-i,5+i*2,28+i*2,2,ink);r(12-i,5+i*2,24+i*2,2,i%2?'#da554a':'#fa8052');
  }
  r(1,24,46,2,ink);r(10,4,28,2,sun);r(17,44,14,2,'#b57249');
}
export function drawMap(canvas,s){
  const cols=canvas.clientWidth<540?13:19,rows=11;
  canvas.width=cols*16;canvas.height=rows*16;
  const c=canvas.getContext('2d');
  const ox=Math.max(0,Math.min(width-cols,s.x-Math.floor(cols/2)));
  const oy=Math.max(0,Math.min(height-rows,s.y-5));
  c.translate(-ox*16,-oy*16);
  for(let j=oy;j<oy+rows;j++)for(let i=ox;i<ox+cols;i++){
    const t=tile(i,j),x=i*16,y=j*16,seed=(i*41+j*7+i*j)%13;
    const r=(a,b,w,h,color)=>pixel(c,x+a,y+b,w,h,color);
    if(t==='water'||t==='bridge'){
      r(0,0,16,16,'#3f98bd');r(0,0,16,2,'#51b5c6');
      r(seed,6,4,1,'#93e5d7');r(9-seed%6,12,6,1,'#277daa');
      if(t==='bridge'){
        for(let k=0;k<16;k+=4){r(k,0,4,16,'#854c38');r(k,2,3,12,'#dc9d58')}
        r(0,0,16,2,ink);r(0,13,16,2,ink);r(0,12,16,1,sun);
      }
    }else if(t==='path'){
      r(0,0,16,16,'#efd084');r(seed,5,3,2,'#d7ad65');r(9,9,4,1,'#fff0ae');
      for(const d of [-1,1])if(!['path','bridge'].includes(tile(i,j+d)))r(0,d===1?15:0,16,1,'#cf9859');
    }else{
      r(0,0,16,16,green);r(seed,4,2,2,shade);r(6,11,2,1,'#b0e47e');
      if(t==='grass')for(let k=0;k<4;k++){
        const a=k%2*8,b=Math.floor(k/2)*8;
        r(a,b+2,7,6,leaf);r(a+2,b+1,3,6,'#46a35e');r(a+3,b,1,4,'#c7e85d');
      }
      if(t==='lawn'&&seed%3===0){r(7,8,1,4,leaf);r(5,6,5,3,seed?light:'#ff8360');r(7,7,1,1,sun)}
    }
  }
  for(const b of buildings)cabin(c,b.x*16,b.y*16,b.tower,s.lit);
  for(let j=oy;j<=oy+rows;j++)for(let i=ox;i<ox+cols;i++){
    const x=i*16,y=j*16;
    if(tile(i,j)==='tree'){
      pixel(c,x+5,y+7,6,9,ink);pixel(c,x+6,y+10,3,6,'#9b6041');
      for(let k=0;k<4;k++){
        const w=6+k*3;
        pixel(c,x+8-(w>>1),y-6+k*4,w,6,leaf);
        pixel(c,x+9-(w>>1),y-6+k*4,w-2,3,k===0?'#abdf69':'#419655');
      }
    }
  }
  for(const p of people){
    person(c,p.x*16,p.y*16,p.rival?'#9169c5':'#3cc1d3',false);
    if(p.rival&&!s[p.id]){
      pixel(c,p.x*16+8,p.y*16-7,2,4,ink);pixel(c,p.x*16+8,p.y*16-2,2,1,ink);
    }
  }
  person(c,s.x*16,s.y*16,'#fb634f',true);
  if(s.team.length)face(c,s.team.find(m=>m.hp>0).key,s.x*16-9,s.y*16+6);
}
