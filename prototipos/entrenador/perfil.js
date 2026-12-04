'use strict';

const $ = selector => document.querySelector(selector);
const members = [
  {name: 'Bulbasaur', id: 1, type: 'Planta · Veneno'},
  {name: 'Squirtle', id: 7, type: 'Agua'},
  {name: 'Pikachu', id: 25, type: 'Eléctrico'}
];
const islands = [
  {name: 'Melemele', icon: 'waves', ink: '#1b675d', note: 'Primer desembarco en el puerto de Hauoli.'},
  {name: 'Akala', icon: 'leaf', ink: '#88411e', note: 'Una parada en el mercado de Ciudad Konikoni.'},
  {name: 'Poni', icon: 'peak', ink: '#68467b', note: 'Última etapa por los senderos del Gran Cañón.'}
];
const sprite = member => '../pokedex/sprites/' + member.id + '.png';
const number = member => 'N.º ' + String(member.id).padStart(3, '0');
const links = [...document.querySelectorAll('nav a')];

// Catálogo de muestra de la maqueta. Los títulos reales se resolverán en el servidor.
const titles = {
  explorer: {name: 'Exploradora', rarity: 'Común', icon: 'leaf'},
  voyager: {name: 'Trotamundos', rarity: 'Raro', icon: 'compass'},
  founder: {name: 'DEV', rarity: 'Exclusivo del fundador', icon: 'bolt'}
};
for (const slot of document.querySelectorAll('.title-slot')) {
  const title = titles[slot.dataset.title];
  if (!title) continue;
  slot.innerHTML = `<span class="trainer-title"><svg aria-hidden="true"><use href="#${title.icon}"/></svg>${title.name}</span>`;
  slot.querySelector('.trainer-title').title = title.rarity;
  const rarity = document.createElement('span');
  rarity.className = 'sr-only';
  rarity.textContent = ' · ' + title.rarity;
  slot.firstElementChild.append(rarity);
}

function showView() {
  const active = links.find(link => link.hash === location.hash) || links[0];
  for (const link of links) {
    document.getElementById('view-' + link.hash.slice(1)).hidden = link !== active;
    if (link === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.documentElement.dataset.view = active.hash.slice(1);
  document.title = active.textContent + ' · NeggyDex';
}
window.addEventListener('hashchange', () => {
  showView();
  window.scrollTo(0, 0);
});
showView();
$('.skip').addEventListener('click', event => {
  event.preventDefault();
  $('#perfil').focus();
});

function showTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#theme').setAttribute('aria-pressed', String(dark));
}
showTheme(matchMedia('(prefers-color-scheme: dark)').matches);
$('#theme').addEventListener('click', () => showTheme(document.documentElement.dataset.theme !== 'dark'));

function selectPartner(member) {
  $('.partner').src = sprite(member);
  $('.partner').alt = member.name + ', compañero de ruta';
  for (const button of $('[data-team="hub"]').children) {
    const selected = Number(button.value) === member.id;
    button.setAttribute('aria-pressed', String(selected));
    button.querySelector('.mark').textContent = selected ? '✓' : '';
  }
}
function openMember(member) {
  $('#species-art').src = sprite(member);
  $('#species-name').textContent = member.name;
  $('#species-detail').textContent = number(member) + ' · ' + member.type;
  $('#species').showModal();
}
for (const team of document.querySelectorAll('[data-team]')) {
  const isHub = team.dataset.team === 'hub';
  for (const member of members) {
    const button = document.createElement('button');
    button.className = 'member';
    button.value = member.id;
    button.innerHTML = `<img alt="" src="${sprite(member)}"><span><small>${number(member)}</small><strong>${member.name}</strong></span><span class="mark" aria-hidden="true">↗</span>`;
    button.addEventListener('click', () => isHub ? selectPartner(member) : openMember(member));
    team.append(button);
  }
}
selectPartner(members[0]);
for (const key of ['position', 'trainer-scale', 'partner-scale']) {
  const control = document.getElementById(key);
  control.addEventListener('change', () => $('.landscape').style.setProperty('--' + key, control.value));
}
$('#close').addEventListener('click', () => $('#species').close());

let page = 0;
function openIsland(index) {
  page = (index + islands.length) % islands.length;
  const island = islands[page];
  $('.stamp').style.color = island.ink;
  $('.stamp use').setAttribute('href', '#' + island.icon);
  $('.stamp b').textContent = island.name.toUpperCase();
  $('#island-name').textContent = 'Isla ' + island.name;
  $('#island-note').textContent = island.note;
  $('#page-number').textContent = 'Sello ' + (page + 1) + ' de ' + islands.length;
  for (const [i, button] of [...$('#stamps').children].entries()) {
    button.setAttribute('aria-pressed', String(i === page));
    button.querySelector('.mark').textContent = i === page ? '✓' : '';
  }
}
for (const [index, island] of islands.entries()) {
  const button = document.createElement('button');
  button.className = 'island';
  button.innerHTML = `<svg aria-hidden="true"><use href="#${island.icon}"/></svg><span><small>Visado insular</small><strong>${island.name}</strong></span><span class="mark" aria-hidden="true"></span>`;
  button.addEventListener('click', () => openIsland(index));
  $('#stamps').append(button);
}
openIsland(0);
$('#prev').addEventListener('click', () => openIsland(page - 1));
$('#next').addEventListener('click', () => openIsland(page + 1));
$('#flip').addEventListener('click', () => {
  const back = $('#league-back').hidden;
  $('#league-front').hidden = back;
  $('#league-back').hidden = !back;
  $('#flip').setAttribute('aria-pressed', String(back));
});
