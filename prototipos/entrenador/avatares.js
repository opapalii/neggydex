'use strict';

// La región y la generación corresponden a la edición representada por el sprite.
const avatarGroups = [
  {region: 'Hoenn', gen: 6, artist: 'Brumirage', entries: [
    ['may-contest', 'Aura', 'Protagonista'], ['brendan-contest', 'Bruno', 'Protagonista'],
    ['tateandliza-gen6', 'Vito y Leti', 'Líderes de gimnasio'], ['phoebe-gen6', 'Fátima', 'Alto Mando'],
    ['lisia', 'Ariana', 'Coordinadora'], ['archie-gen6', 'Aquiles', 'Equipo Aqua']
  ]},
  {region: 'Kanto', gen: 7, artist: 'Brumirage', entries: [
    ['chase', 'Chase', 'Protagonista'], ['elaine', 'Elaine', 'Protagonista'],
    ['koga-lgpe', 'Koga', 'Líder de gimnasio'], ['agatha-lgpe', 'Agatha', 'Alto Mando'], ['lorelei-lgpe', 'Lorelei', 'Alto Mando']
  ]},
  {region: 'Kalos', gen: 6, artist: 'Brumirage', entries: [['calem', 'Kalm', 'Protagonista']]},
  {region: 'Alola', gen: 7, artist: 'Beliot419', entries: [
    ['selene', 'Selene', 'Protagonista'], ['elio', 'Elio', 'Protagonista'],
    ['red-gen7', 'Rojo', 'Campeón'], ['blue-gen7', 'Azul', 'Campeón'],
    ['youngster-gen7', 'Joven', 'Clase de entrenador'], ['lass-gen7', 'Chica', 'Clase de entrenador'],
    ['hiker-gen7', 'Montañero', 'Clase de entrenador'], ['beauty-gen7', 'Modelo', 'Clase de entrenador'],
    ['pokemonbreeder-gen7', 'Criapokémon', 'Clase de entrenador'], ['aetheremployeef', 'Empleada Aether', 'Clase de entrenador']
  ]},
  {region: 'Galar', gen: 8, artist: 'Brumirage', entries: [
    ['leon-tower', 'Lionel', 'Campeón'], ['nessa', 'Cathy', 'Líder de gimnasio'], ['raihan', 'Roy', 'Líder de gimnasio'],
    ['victor-dojo', 'Victor', 'Protagonista'], ['hop', 'Paul', 'Rival'], ['sonia', 'Sonia', 'Investigadora'],
    ['magnolia', 'Magnolia', 'Profesora'], ['peony', 'Peony', 'Campeón']
  ]},
  {region: 'Hisui', gen: 8, artist: 'Brumirage', entries: [
    ['akari', 'Kira', 'Protagonista'], ['rei', 'Luka', 'Protagonista'], ['adaman', 'Adamas', 'Clan Diamante'],
    ['mai', 'Mai', 'Guardiana'], ['arezu', 'Arezu', 'Guardiana'], ['lian', 'Lian', 'Guardián'],
    ['cogita', 'Cogita', 'Erudita'], ['calaba', 'Calaba', 'Guardiana']
  ]},
  {region: 'Paldea', gen: 9, artist: 'Brumirage', entries: [
    ['sada-ai', 'IA de Albora', 'Profesora'], ['turo-ai', 'IA de Turo', 'Profesor']
  ]}
];
const avatars = avatarGroups.flatMap(({region, gen, artist, entries}) =>
  entries.map(([id, name, role]) => ({id, name, role, region, gen, artist})));
const avatarPath = avatar => '../../assets/trainers/' + avatar.id + '.png';
let selectedAvatar = avatars.find(avatar => avatar.id === 'selene');

function applyAvatar(avatar) {
  selectedAvatar = avatar;
  for (const image of document.querySelectorAll('img[data-avatar]')) {
    image.src = avatarPath(avatar);
    image.alt = 'Avatar de Lúa: ' + avatar.name;
    image.title = avatar.name + ' · Pixel art de ' + avatar.artist;
  }
}
function filterAvatars() {
  const cards = document.createDocumentFragment();
  const matches = avatars.filter(avatar =>
    (!$('#region').value || avatar.region === $('#region').value) &&
    (!$('#generation').value || avatar.gen === Number($('#generation').value)));
  for (const avatar of matches) {
    const button = document.createElement('button');
    button.className = 'avatar-option';
    button.setAttribute('aria-pressed', String(avatar === selectedAvatar));
    button.innerHTML = `<img width="80" height="80" alt="" src="${avatarPath(avatar)}"><strong>${avatar.name}</strong><small>${avatar.role}</small><small>${avatar.artist}</small>`;
    button.addEventListener('click', () => {
      applyAvatar(avatar);
      $('#wardrobe').close();
    });
    cards.append(button);
  }
  $('#avatars').replaceChildren(cards);
  $('#catalog-count').textContent = matches.length ? matches.length + ' de ' + avatars.length + ' avatares' : 'Sin coincidencias. Cambia la región o la generación.';
}
for (const group of avatarGroups) $('#region').add(new Option(group.region, group.region));
for (const gen of [...new Set(avatarGroups.map(group => group.gen))].sort()) {
  $('#generation').add(new Option('Gen. ' + gen, gen));
}
$('#region').addEventListener('change', filterAvatars);
$('#generation').addEventListener('change', filterAvatars);
$('#choose-avatar').addEventListener('click', () => {
  filterAvatars();
  $('#wardrobe').showModal();
});
applyAvatar(selectedAvatar);
