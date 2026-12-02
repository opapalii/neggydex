'use strict';

const especies = [
  {id: 1, nombre: 'Bulbasaur', tipos: ['Planta', 'Veneno'], altura: '0,7', peso: '6,9', nota: 'La semilla de su lomo crece con él. Cuando descansa al sol, las hojas nuevas empiezan a abrirse.'},
  {id: 4, nombre: 'Charmander', tipos: ['Fuego'], altura: '0,6', peso: '8,5', nota: 'La llama de su cola arde desde que nace. Su brillo cambia con el ánimo y la salud del Pokémon.'},
  {id: 7, nombre: 'Squirtle', tipos: ['Agua'], altura: '0,5', peso: '9,0', nota: 'Se recoge dentro del caparazón para protegerse. Su forma redondeada le ayuda a avanzar bajo el agua.'},
  {id: 12, nombre: 'Butterfree', tipos: ['Bicho', 'Volador'], altura: '1,1', peso: '32,0', nota: 'Detecta flores lejanas y recoge su néctar. Un fino polvo sobre las alas le permite volar incluso bajo la lluvia.'},
  {id: 16, nombre: 'Pidgey', tipos: ['Normal', 'Volador'], altura: '0,3', peso: '1,8', nota: 'Se orienta con facilidad entre los árboles. Levanta arena con las alas para distraer a sus rivales.'},
  {id: 25, nombre: 'Pikachu', tipos: ['Eléctrico'], altura: '0,4', peso: '6,0', nota: 'Guarda electricidad en las mejillas. Al acercarse a otro Pikachu, pequeñas chispas saltan entre los dos.'}
];
const tintas = {
  Planta: ['#c5dd8f','#2b4924','leaf'], Veneno: ['#e7c1ed','#54305f','drop'],
  Fuego: ['#ffbb8b','#6c331c','flame'], Agua: ['#a7dfe7','#17495b','drop'],
  Bicho: ['#d3dfa0','#3d511f','bug'], Volador: ['#d2d3ff','#373563','wing'],
  Normal: ['#e0cdb7','#534030','paw'], Eléctrico: ['#ffe47c','#564312','bolt']
};
const formas = {
  ball:'M5 1h6v2h3v3h1v5h-2v2h-2v2H5v-2H2v-3H1V6h2V3h2zM5 4v2H3v1h3V6h4v1h3V6h-1V4zM3 9v1h2v2h6v-2h2V9h-3v2H6V9zM7 7v3h2V7z',
  index:'M1 2h13v12H1zM4 4v2h7V4zm0 4v1h6V8zm0 3v1h7v-1z',
  arrow:'M7 2h3v2h2v2h2v4h-2v2h-2v2H7v-3h2V9H1V7h8V5H7z',
  search:'M3 1h6v1h2v2h1v5h-1v1h1v2h2v2h-2v-1h-2v-2H8v1H4v-1H2V9H1V4h2zm1 3v5h5V4z',
  cross:'M7 0h2v5H7zM0 7h5v2H0zm11 0h5v2h-5zM7 11h2v5H7z',
  leaf:'M12 1h3v5h-1v4h-2v2H7v1H4v2H2v-3h2V7h2V5h2V3h4zM6 10v2h1v-2h2V8h2V6H9v2H7v2z',
  bolt:'M8 1h5L9 7h5L5 16l2-7H2z', drop:'M7 1h2v3h2v3h2v3h1v2h-2v2H5v-1H3v-2H2V8h2V6h1V4h2z',
  flame:'M8 0h2v4h2v2h2v5h-1v2h-2v2H5v-2H3v-2H2V7h2V5h1v3h2V5h1z',
  bug:'M3 1h2v2h2v1h2V3h2V1h2v2h-1v2h-2v1h2v2h3v2h-3v1h2v2h-3v1H9V7H7v7H5v-1H2v-2h2v-1H1V8h3V6h2V5H4V3H3z',
  wing:'M1 8h4V6h3V4h4V2h3v4h-2v2h-2v2H8v2H5v2H2v-2h2v-2H1z',paw:'M2 3h2v4H2zm4-2h2v5H6zm4 0h2v5h-2zm3 3h2v4h-2zM6 8h4v1h2v2h2v3H3v-3h1v-2h2z',
  pen:'M11 1h2v2h2v2l-8 8-5 1 1-5zM4 10v2h2z',
  signal:'M1 7h2v4H1zm4-4h2v11H5zm4-2h2v14H9zm4 5h2v5h-2z',
  dial:'M1 4h14v2H1zm0 6h14v2H1zM4 2h3v6H4zm5 6h3v6H9z'
};
const $ = selector => document.querySelector(selector);
const icono = key => '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="'+formas[key]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(el => {el.innerHTML = icono(el.dataset.icon)});
const numero = mon => 'N.º '+String(mon.id).padStart(3,'0');
const imagen = mon => 'sprites/'+mon.id+'.png';
function etiquetas(mon){
  return mon.tipos.map(tipo => {
    const [claro,oscuro,forma] = tintas[tipo];
    return '<span class="type" style="--wash:'+claro+';--ink:'+oscuro+'">'+icono(forma)+tipo+'</span>';
  }).join('');
}

const indice = $('#especies');
function seleccion(mon) {
  document.body.style.setProperty('--dial', ((especies.indexOf(mon) + 0.5) / especies.length * 100) + '%');
  const datos = '<div><dt>Altura</dt><dd>'+mon.altura+' m</dd></div><div><dt>Peso</dt><dd>'+mon.peso+' kg</dd></div>';
  for (const [selector, valor] of [['.species-name',mon.nombre],['.species-id',numero(mon)],['.detail-id',numero(mon)],['#entry-name',mon.nombre],['.description',mon.nota],['.note-text',mon.nota],['.plate-id',String(mon.id).padStart(3,'0')],['.caption-name',mon.nombre]]) {
    const el = $(selector);
    if(el) el.textContent = valor;
  }
  for(const el of document.querySelectorAll('.species-types,.detail-types')) el.innerHTML = etiquetas(mon);
  for(const el of document.querySelectorAll('.facts')) el.innerHTML = datos;
  for(const el of document.querySelectorAll('.subject,.detail-art')) el.src = imagen(mon);
  document.body.style.setProperty('--tono',tintas[mon.tipos[0]][0]);
  for(const btn of indice.children) btn.setAttribute('aria-pressed',String(Number(btn.value) === mon.id));
}
for(const mon of especies) {
  const button = document.createElement('button');
  button.className = 'card';
  button.value = mon.id;
  button.style.setProperty('--wash',tintas[mon.tipos[0]][0]);
  button.style.setProperty('--ink',tintas[mon.tipos[0]][1]);
  button.innerHTML = '<span class="window">'+icono(tintas[mon.tipos[0]][2])+'<img src="'+imagen(mon)+'" alt=""></span><span class="tag"><small>'+numero(mon)+'</small><strong>'+mon.nombre+'</strong></span>';
  button.addEventListener('click',() => {
    seleccion(mon);
    if ($('.species-name').getBoundingClientRect().bottom < 0) {
      $('.species-name').focus({preventScroll:true});
      $('.subject').scrollIntoView({block:'center'});
    }
  });
  indice.append(button);
}
$('.species-name').tabIndex = -1;
seleccion(especies[5]);
$('input[type=search]').addEventListener('input',event => {
  const term = event.target.value.trim().toLowerCase();
  especies.forEach((mon,i) => {indice.children[i].hidden = !(mon.nombre.toLowerCase().includes(term) || String(mon.id).padStart(3,'0').includes(term))});
  $('.empty').hidden = !!indice.querySelector('button:not([hidden])');
});
const dialog = $('dialog');
$('.open').addEventListener('click',()=>dialog.showModal());
$('.close').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
