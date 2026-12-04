import {avatars,defaultDesign,designOptions,backgrounds,palettes,sceneUrl,forms} from '../online/card-design.mjs';
const byId=id=>document.getElementById(id);
const poke=(id,shiny=false)=>'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/'+(shiny?'shiny/':'')+id+'.png';
const portrait=id=>'assets/trainers/'+id+'.png';
const images=new Map();
function image(url){
  if(!images.has(url))images.set(url,new Promise(resolve=>{
    const img=new Image();img.crossOrigin='anonymous';img.onload=()=>resolve(img);
    img.onerror=()=>{images.delete(url);resolve(null)};img.src=url;
  }));
  return images.get(url);
}
const backdrop=id=>sceneUrl(id)?'url("'+sceneUrl(id)+'")':'linear-gradient(135deg,'+palettes[id].join(',')+')';
export function createEditor(form,refresh,showSpecies){
  let design={...defaultDesign},card,back=false,revision=0,ready,region='',generation='';
  const canvas=byId('trainer-card'),options=byId('league-options');
  const summary=byId('league-library');
  function change(key,value){design={...design,[key]:value};refresh()}
  function group(label){const box=document.createElement('details');const heading=document.createElement('summary');heading.textContent=label;box.append(heading);options.append(box);return box}
  function choices(box,key,values){
    const row=document.createElement('div');row.className='league-choices';box.append(row);
    for(const value of values){
      const b=document.createElement('button');b.type='button';b.dataset.key=key;b.dataset.value=value;
      if(key==='trainer'){const a=avatars.find(a=>a.id===value);b.textContent=a.name;b.title=a.role+' · '+a.artist;b.dataset.region=a.region;b.dataset.gen=a.gen;
        const img=new Image(80,80);img.alt='';img.loading='lazy';img.src=portrait(value);b.prepend(img)}
      else {b.textContent=key==='trainerScale'?['Menor','Normal','Mayor'][value+1]:String(value);if(backgrounds.includes(value)){const sw=document.createElement('i');sw.style.backgroundImage=backdrop(value);b.prepend(sw)}}
      b.onclick=()=>change(key,value);row.append(b);
    }
    return row;
  }
  const gallery=group('Entrenador · Brumirage y Beliot419');
  function filter(label,values,update){
    const l=document.createElement('label'),s=document.createElement('select');l.append(label,s);gallery.append(l);s.add(new Option('Todas',''));
    for(const v of new Set(values))s.add(new Option(v,v));
    s.onchange=()=>{update(s.value);filterGallery()};
  }
  function filterGallery(){for(const b of gallery.querySelectorAll('button'))b.hidden=!!((region&&region!==b.dataset.region)||(generation&&generation!==b.dataset.gen))}
  filter('Región',avatars.map(a=>a.region),v=>region=v);filter('Generación',avatars.map(a=>a.gen),v=>generation=v);
  choices(gallery,'trainer',designOptions.trainer);
  for(const [key,label] of Object.entries({layout:'Composición',background:'Fondo de tarjeta',banner:'Banner del perfil',frame:'Marco',pattern:'Patrón',title:'Título',sticker:'Pegatina',trainerScale:'Escala del entrenador',scale:'Tamaño del compañero',facing:'Orientación del compañero'}))choices(group(label),key,designOptions[key]);
  const effects=group('Encuadre, color y efectos');
  for(const [key,label,type] of [['trainerX','Entrenador · horizontal','range'],['trainerY','Entrenador · vertical','range'],['x','Compañero · horizontal','range'],['y','Compañero · vertical','range'],['color','Color de la tarjeta','color'],['shiny','Compañero shiny','checkbox'],['holo','Acabado holográfico','checkbox']]){
    const l=document.createElement('label'),i=document.createElement('input');i.type=type;i.dataset.control=key;l.append(label,i);effects.append(l);
    i.oninput=()=>change(key,type==='checkbox'?i.checked:type==='range'?i.valueAsNumber:i.value);
  }
  const formGallery=group('Forma del compañero');let species=0;
  function showForms(id){
    if(species===id)return;species=id;formGallery.querySelector('div')?.remove();
    const row=choices(formGallery,'form',[0,...Object.keys(forms[id]||{}).map(Number)]);
    for(const b of row.children){const n=Number(b.dataset.value);b.textContent=n?forms[id][n].replaceAll('-',' '):'Base';const img=new Image(64,64);img.loading='lazy';img.alt='';img.src=poke(n||id);b.prepend(img)}
  }
  function paint(c,trainer,partner,bg){
    const width=Math.max(280,Math.floor(canvas.clientWidth||640)),height=(width<500?320:452)+Math.max(0,c.design.trainerScale)*80;
    canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;
    const d=c.design,pass=d.layout==='Pasaporte',field=d.layout==='Campo',ink=pass?'#232d28':'#ffffff';
    ctx.fillStyle=d.color;ctx.fillRect(0,0,width,height);
    if(bg){const factor=Math.max(width/bg.width,height/bg.height);ctx.drawImage(bg,(width-bg.width*factor)/2,(height-bg.height*factor)/2,bg.width*factor,bg.height*factor)}
    else if(palettes[d.background]){const g=ctx.createLinearGradient(0,0,width,height);palettes[d.background].forEach((col,i)=>g.addColorStop(i,col));ctx.fillStyle=g;ctx.fillRect(0,0,width,height)}
    if(d.pattern!=='Liso'){ctx.fillStyle='#ffffff30';for(let i=0;i<height;i+=14){if(d.pattern==='Rayas')ctx.fillRect(0,i,width,2);else for(let j=0;j<width;j+=14)ctx.fillRect(j,i,3,3)}}
    if(!field){ctx.fillStyle=pass?'#fff3d4ed':d.color+'e6';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(width*(pass?.40:.53),0);ctx.lineTo(width*(pass?.40:.32),height);ctx.lineTo(0,height);ctx.fill()}
    if(!back){
      ctx.font='bold 14px monospace';ctx.fillStyle=pass?'#234b47':'#101d2e';ctx.fillRect(8,9,pass?154:144,25);
      ctx.fillStyle='#fffae2';ctx.fillText(pass?'PASAPORTE REGIONAL':field?'TARJETA DE CAMPO':'TRAINER LEAGUE',14,26);
      if(pass){ctx.strokeStyle='#8c784c';ctx.setLineDash([3,5]);ctx.beginPath();ctx.moveTo(Math.round(width*.4),32);ctx.lineTo(Math.round(width*.4),height-62);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#243b36';ctx.font='italic 20px Georgia';ctx.fillText(c.region,16,63)}
      else if(!field){ctx.fillStyle='#ddff93';ctx.font='italic bold '+Math.round(width<500?38:64)+'px sans-serif';ctx.fillText('#'+String(c.avatarPokemon).padStart(3,'0'),12,Math.round(height*.25),width*.43)}
    }
    const strip=pass?'#fff3dc':'#192539';ctx.fillStyle=strip;ctx.fillRect(0,height-61,width,61);
    const scale=width<500?3:5;
    if(!back&&trainer){const side=(scale+d.trainerScale)*80;ctx.drawImage(trainer,Math.round((width-side)*d.trainerX/100),Math.round((height-52-side)*d.trainerY/100),side,side)}
    if(!back&&partner){const w=partner.naturalWidth*d.scale,h=partner.naturalHeight*d.scale,x=Math.round((width-w)*d.x/100),y=Math.round((height-50-h)*d.y/100);ctx.save();if(d.facing==='Derecha'){ctx.translate(x+w,y);ctx.scale(-1,1)}else ctx.translate(x,y);ctx.drawImage(partner,0,0,w,h);ctx.restore()}
    if(back){ctx.fillStyle='#172238e8';ctx.fillRect(12,18,width-24,height-98);ctx.fillStyle='white';ctx.font='bold 22px sans-serif';ctx.fillText('Ficha de entrenador',24,60);ctx.font='18px sans-serif';ctx.fillText(c.region+' · '+d.title,24,100);ctx.fillText('Compañero #'+c.avatarPokemon,24,140)}
    if(d.holo){const g=ctx.createLinearGradient(0,height,width,0);['#26e8ed00','#74f8ff55','#c285ea44','#ffffff00'].forEach((v,i)=>g.addColorStop(i/3,v));ctx.fillStyle=g;ctx.fillRect(0,0,width,height-61)}
    ctx.fillStyle=ink;ctx.font=pass?'bold 23px Georgia':'bold 23px sans-serif';ctx.fillText(c.displayName||'Entrenador',16,height-32,width-32);
    ctx.font='14px monospace';ctx.fillText((c.reward?.titleName||d.title)+' · '+c.region,16,height-11,width-32);
    if(c.reward?.card){ctx.strokeStyle='#7ed9f5';ctx.lineWidth=1;for(let x=14;x<width;x+=14){ctx.beginPath();ctx.moveTo(x,4);ctx.lineTo(x,10);ctx.stroke()}}
    if(c.reward?.badge){ctx.fillStyle='#ffe67e';ctx.font='bold 30px monospace';ctx.fillText('✧',width-45,height-28)}
    if(c.reward?.frame||c.reward?.title==='dev'){ctx.strokeStyle=c.reward?.title==='dev'?'#9df4ff':'#c3e69e';ctx.lineWidth=2;ctx.strokeRect(6,6,width-12,height-12)}
    if(d.sticker!=='Ninguna'){ctx.font='30px sans-serif';ctx.fillStyle='#ffe67e';ctx.fillText({Estrella:'★',Rayo:'ϟ',Diamante:'◆'}[d.sticker],18,40)}
    ctx.strokeStyle=d.color;ctx.lineWidth=4;ctx.strokeRect(2,2,width-4,height-4);
    if(d.frame==='Doble'){ctx.strokeStyle='#eee6c5';ctx.lineWidth=1;ctx.strokeRect(6,6,width-12,height-12)}
    if(d.frame==='Esquinas'){ctx.fillStyle='#fad383';for(const x of [3,width-26])for(const y of [3,height-8])ctx.fillRect(x,y,23,5)}
  }
  function draw(){
    if(!card||!canvas.clientWidth)return;const serial=++revision,c=card,d=c.design;
    const art=Promise.all([image(portrait(d.trainer)),sceneUrl(d.background)?image(sceneUrl(d.background)):null]);
    art.then(([t,b])=>{if(serial===revision)paint(c,t,null,b)});
    ready=Promise.all([art,image(poke(d.form||c.avatarPokemon,d.shiny))]).then(([[t,b],p])=>[t,p,b]).then(([t,p,b])=>{
      if(serial!==revision)return false;paint(c,t,p,b);return !!(t&&p&&(b||!sceneUrl(d.background)));
    });
  }
  new ResizeObserver(draw).observe(canvas);
  byId('card-edit').onclick=()=>{form.hidden=false;form.scrollIntoView({block:'start'});form.elements.displayName.focus()};
  byId('card-default').onclick=()=>{design={...defaultDesign};refresh()};
  byId('card-flip').onclick=()=>{back=!back;draw()};
  byId('card-png').onclick=async()=>{draw();if(!await ready){byId('league-notice').textContent='Falta una imagen. Comprueba la conexión e inténtalo de nuevo.';return}
    const link=document.createElement('a');link.download='neggydex-tarjeta.png';link.href=canvas.toDataURL();link.click();byId('league-notice').textContent='Tarjeta exportada.'};
  return {value:()=>({...design}),load:(d,theme)=>{design={...defaultDesign,color:({mar:'#244b70',coral:'#773e52',noche:'#493c69'})[theme]||defaultDesign.color,...d};back=false},
    setColor:v=>{design.color=v},resetForm:()=>{design.form=0},render:c=>{card=c;showForms(c.avatarPokemon);document.querySelector('.league-banner').style.backgroundImage=backdrop(design.banner);
      for(const b of options.querySelectorAll('[data-key]'))b.setAttribute('aria-pressed',String(String(design[b.dataset.key])===b.dataset.value));
      for(const i of effects.querySelectorAll('input')){if(i.type==='checkbox')i.checked=design[i.dataset.control];else i.value=design[i.dataset.control]}draw()},
    clear:()=>{card=null;revision++;canvas.width=canvas.width;summary.replaceChildren();byId('league-notice').textContent=''},
    library:data=>{summary.replaceChildren();const h=document.createElement('h3');h.textContent='Equipo destacado';summary.append(h);
      const t=data.teams[0];summary.append(t?.name||'Aún no hay equipos guardados.');
      function list(ids){const row=document.createElement('div');for(const id of ids){const i=new Image(64,64);i.src=poke(id);i.alt='';i.loading='lazy';const button=document.createElement('button');button.type='button';button.className='league-species';button.setAttribute('aria-label','Ver ficha del Pokémon '+id);button.onclick=()=>showSpecies(id);button.append(i);row.append(button)}summary.append(row)}
      if(t)list(t.m.filter(Boolean).map(m=>m.id));const f=document.createElement('h3');f.textContent='Favoritos · '+data.favorites.length;summary.append(f);list(data.favorites);
      const count=document.createElement('small');count.textContent=data.teams.length+' equipos guardados';summary.append(count)}
  };
}
