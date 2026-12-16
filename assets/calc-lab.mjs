// El simulador se comparte con Arena y sólo se descarga al pedir datos o modificadores.
const typedItems = {
  normal:'Silk Scarf', fire:'Charcoal', water:'Mystic Water', electric:'Magnet', grass:'Miracle Seed',
  ice:'Never-Melt Ice', fighting:'Black Belt', poison:'Poison Barb', ground:'Soft Sand', flying:'Sharp Beak',
  psychic:'Twisted Spoon', bug:'Silver Powder', rock:'Hard Stone', ghost:'Spell Tag', dragon:'Dragon Fang',
  dark:'Black Glasses', steel:'Metal Coat', fairy:'Pixie Plate'
};

function side(config, doubles) {
  // Un lado sin especie es un objetivo neutro, sin tipo, con cifras manuales.
  const neutral = {species:'Mew', ability:'No Ability', moves:['Pound']};
  const team = [{
    ...neutral, ...config.set, level:config.level, ability:config.ability, item:config.item,
    moves:['Pound'], evs:config.evs, ivs:config.ivs, nature:config.nature
  }];
  if(doubles) team.push(neutral);
  return {name:'Lab', team};
}

function standardMove(dex, id) {
  const move = dex.getActiveMove(id);
  if(!move.exists || move.gen > dex.gen || move.isMax || move.isZ)
    throw Error('Movimiento no disponible en esta generación.');
  if(move.category === 'Status') throw Error('Este movimiento no hace daño directo.');
  if(!move.basePower || move.basePowerCallback || move.onModifyType || move.onModifyMove ||
      move.overrideOffensivePokemon || move.overrideOffensiveStat || move.damageCallback ||
      move.multihit || move.ohko || move.damage || move.ignoreAbility)
    throw Error('Este ataque requiere condiciones especiales. Introduce los datos de un impacto manualmente.');
  return move;
}

// Una batalla efímera por escenario. Los 16 giros sólo cambian la variación de daño.
// No se ejecutan turnos, cambios de PS ni mensajes de la partida real.
export function calculateHit(sim, input) {
  const {gen, a, d, moveId, type, category, power, crit, doubles, spread, weather, terrain} = input;
  const formatid = 'gen' + gen + (doubles ? 'doubles' : '') + 'customgame';
  const dex = sim.Dex.forFormat(formatid);
  for(const s of [a,d]) {
    const species = s.set && dex.species.get(s.set.species);
    if(species && (!species.exists || species.gen > gen)) throw Error('Elige una especie disponible en esta generación.');
  }
  const move = moveId ? standardMove(dex,moveId) : dex.getActiveMove('pound');
  if(!moveId) {
    move.type = type[0].toUpperCase()+type.slice(1);
    move.category = category === 'physical' ? 'Physical' : 'Special';
    move.basePower = power;
    move.flags = {};
  }
  move.willCrit = !!(crit || move.willCrit);
  move.spreadHit = doubles && spread;
  const battle = new sim.Battle({
    formatid, seed:[1,2,3,4], p1:side(a,doubles), p2:side(d,doubles)
  });
  try {
    for(const id of ['p1','p2']) battle.choose(id,doubles?'team 12':'team 1');
    const attacker = battle.p1.active[0], defender = battle.p2.active[0];
    const atk = move.category === 'Physical' ? 'atk' : 'spa';
    const def = move.overrideDefensiveStat || (atk === 'atk' ? 'def' : 'spd');
    for(const [mon, config, key] of [[attacker,a,atk],[defender,d,def]]) {
      if(!config.set) mon.setType('???');
      if(config.stat != null) mon.storedStats[key] = config.stat;
      mon.boosts[key] = config.stage;
      if(config.status && !mon.setStatus(config.status,mon)) throw Error('Ese estado no se puede aplicar a la especie elegida.');
    }
    const hp = d.maxHp ?? defender.maxhp;
    if(d.remaining > hp) throw Error('Los PS actuales superan el máximo del defensor.');
    defender.maxhp = hp;
    defender.hp = d.remaining || hp;
    attacker.hp = Math.max(1,Math.floor(attacker.maxhp*a.percent/100));
    if(weather) battle.field.setWeather(weather,attacker);
    if(terrain) battle.field.setTerrain(terrain,attacker);
    const rolls = [];
    for(let i=85; i<=100; i++){
      battle.randomizer = value=>Math.floor(value*i/100);
      const damage = battle.actions.getDamage(attacker,defender,move,true);
      if(damage !== false && !Number.isInteger(damage)) throw Error('No se puede calcular este movimiento con los ajustes actuales.');
      rolls.push(damage || 0);
    }
    return {
      hp, target:defender.hp, rolls, attack:attacker.storedStats[atk], defense:defender.storedStats[def],
      atk, def, critical:move.willCrit, stab:attacker.hasType(move.type),
      effectiveness:rolls[15] ? 2 ** defender.getMoveHitData(move).typeMod : 0
    };
  } finally { battle.destroy(); }
}

function mount() {
  const field = id => $(id).value;
  const number = id => $(id).valueAsNumber;
  const optional = id => field(id) === 'none' ? '' : field(id);
  const root = $('v-calc'), sides = ['a','d'];
  const slots = {a:null,d:null};
  const manual = new Set();
  const key = 'neggydex_calcs_v1';
  let owner = trainerCloud, history = [], current, moveId, sim, loading, localDex;
  const selected = id => $(id).selectedOptions[0]?.textContent;
  const data = () => sim.Dex.forGen(+field('calc-gen'));

  function message(value) {
    current = null;
    $('calc-save').disabled = true;
    $('res').textContent = value;
  }
  async function load() {
    if(sim) return true;
    message('Cargando datos competitivos…');
    try {
      loading ??= import('../online/competitive.mjs').then(core=>core.simulator());
      sim = await loading;
      return true;
    } catch {
      loading = null;
      message('No se pudo abrir el simulador. Recarga para reintentar o introduce un ataque manual sin modificadores.');
      return false;
    }
  }

  function sideData(s) {
    const member = slots[s], team = field(s+'-ev') === 'team';
    const physical = field('mv-cat')==='physical';
    const stat = s==='a' ? (physical?'atk':'spa') :
      (moveId && data().moves.get(moveId).overrideDefensiveStat) || (physical?'def':'spd');
    const evs = {[stat]:+field(s+'-ev')*4};
    if(s==='d') evs.hp = evs[stat];
    const item = optional(s+'-item'), ability = optional(s+'-abi');
    return {
      set:member && {species:member.species}, level:number(s+'-lv'),
      evs:team ? member.evs || {} : evs, ivs:team ? member.ivs || {} : {}, nature:team ? member.nature : 'Serious',
      stat:!member || manual.has(s+'-stat') ? number(s+'-stat') : null, stage:+field(s+'-stage'),
      status:field(s+'-status'), item:item === 'typed' ? typedItems[field('mv-type')] : item,
      ability:ability === 'ms' ? 'Multiscale' : ability || 'No Ability'
    };
  }

  function calc() {
    if(sides.some(s=>!slots[s] && field(s+'-name').trim()) || !moveId && field('mv-name').trim())
      return message('Elige una opción de la lista o borra la búsqueda para calcular manualmente.');
    const power = number('mv-pow'), hp = number('d-hp'), target = number('remaining-hp') || hp;
    if(!power || power<1) return message('Introduce una potencia mayor que cero para calcular el daño.');
    const invalid = root.querySelector('input[type=number]:invalid');
    if(invalid) return message('Revisa «'+invalid.labels[0].textContent+'». Introduce un entero entre '+invalid.min+' y '+invalid.max+'.');
    const a = sideData('a'), d = sideData('d');
    a.percent = number('a-hp');
    d.maxHp = !d.set || manual.has('d-hp') ? hp : null;
    d.remaining = number('remaining-hp') || null;
    const weather = optional('wx'), terrain = optional('calc-terrain');
    const doubles = field('calc-mode') === 'double', spread = field('calc-spread') === 'yes';
    const crit = field('crit') === '1.5', type = field('mv-type'), category = field('mv-cat');
    const gen = +field('calc-gen');
    const simple = !a.set && !d.set && !moveId && !doubles && !crit && !weather && !terrain &&
      !a.item && !d.item && !a.stage && !d.stage && !a.status && !d.status && !optional('a-abi') &&
      ['none','ms'].includes(field('d-abi'));
    if(!sim && !simple) {
      void load().then(ok=>{if(ok) calc()});
      return;
    }
    try {
      let result;
      if(simple) {
        if(target > hp) throw Error('Los PS actuales superan el máximo del defensor.');
        const base = baseDamage(a.level,power,a.stat,d.stat);
        const scale = field('d-abi') === 'ms' && hp === target ? .5 : 1;
        const rolls = Array.from({length:16},(_,i)=>Math.max(1,rollDamage(base,85+i,scale)));
        result = {hp,target,rolls,attack:a.stat,defense:d.stat,effectiveness:1,
          atk:category==='physical'?'atk':'spa',def:category==='physical'?'def':'spd'};
      } else {
        result = calculateHit(sim,{a,d,moveId,gen,weather,terrain,doubles,spread,crit,power,type,category});
      }
      $('a-stat').value = result.attack;
      $('d-stat').value = result.defense;
      $('d-hp').value = result.hp;
      $('a-stat-label').textContent = result.atk === 'atk' ? 'Ataque' : 'At. especial';
      $('d-stat-label').textContent = result.def === 'def' ? 'Defensa' : 'Def. especial';
      render(result);
    } catch(error) { message(error.message); }
  }

  function render({hp,target,rolls,effectiveness,stab,critical}) {
    const min = rolls[0], max = rolls[15], ko = rolls.filter(damage=>damage>=target).length;
    const percent = value => (value/hp*100).toLocaleString('es-ES',{maximumFractionDigits:1});
    const chance = (ko*100/16).toLocaleString('es-ES')+' %';
    const activeMods = ['wx','calc-terrain','a-item','a-abi','d-item','d-abi','a-status']
      .filter(id=>optional(id)).map(id=>selected(id));
    if(field('calc-mode')==='double' && field('calc-spread')==='yes') activeMods.push('Varios objetivos ×0,75');
    const notes = [
      !max ? 'Sin efecto' : effectiveness!==1 && 'Eficacia ×'+effectiveness.toLocaleString('es-ES'),
      stab && 'Mismo tipo (×1,5)', critical && 'Golpe crítico (×1,5)', ...activeMods
    ].filter(Boolean);
    const best = Math.ceil(target/max), worst = Math.ceil(target/min);
    const verdict = !max ? 'El defensor es inmune' : ko===16 ? 'KO garantizado al acertar' :
      ko ? 'KO en '+ko+' de 16 tiradas' : (best===worst?best:best+'–'+worst)+' golpes si el intervalo se mantiene';
    const damage = min+' – '+max+' PS';
    $('res').innerHTML = `<div class="big">${damage}</div><div class="pct">${percent(min)} – ${percent(max)} % de los PS máximos</div>
      <div class="hp damage-band" style="--max:${Math.min(100,max/hp*100)}%;--min:${Math.min(100,min/hp*100)}%"></div>
      <p>KO al acertar <b>${chance}</b> con ${target} PS</p><div class="verdict">${verdict}</div>
      <div class="eff">${notes.join(' / ')}</div><div class="sub">Daño por tirada. Los valores subrayados debilitan al defensor.</div>
      <div class="rolls">${rolls.map(d=>'<span class="'+(d>=target?'ko-roll':'')+'">'+d+'</span>').join('')}</div>`;
    const name = moveId ? field('mv-name') : selected('mv-type')+' / '+selected('mv-cat');
    const conditions = ['calc-mode','wx','calc-terrain','a-item','a-abi','d-item','d-abi','a-status','d-status']
      .filter(id=>optional(id)).map(selected);
    if(field('calc-mode')==='double' && field('calc-spread')==='yes') conditions.push('Varios objetivos');
    const describe = (s,label)=>(slots[s]?.label || label)+' Nv. '+field(s+'-lv')+' ('+
      $(s+'-stat-label').textContent+' '+field(s+'-stat')+', '+selected(s+'-stage')+')';
    current = {
      move:name+' ('+field('mv-pow')+')', damage, chance,
      context:[selected('calc-gen'),describe('a','Atacante'),describe('d','Defensor'),target+' PS',...conditions,...notes].join(' / ')
    };
    $('calc-save').disabled = false;
  }

  function records() {
    $('calc-retention').textContent = owner ? 'Hasta 12 resultados en esta sesión. Se borran al cerrar sesión.' :
      'Hasta 12 resultados guardados en este navegador.';
    $('calc-history').replaceChildren(...history.map((row,index)=>{
      const li = document.createElement('li');
      for(const field of ['move','damage','chance','context']) {
        const node = document.createElement(field==='context'?'small':'strong');
        node.textContent = row[field] + (field==='chance'?' de KO':'');
        li.append(node);
      }
      const rm = document.createElement('button');
      rm.type = 'button'; rm.className = 'btn alt calc-rm'; rm.textContent = '×';
      rm.setAttribute('aria-label','Quitar cálculo');
      rm.onclick = ()=>save(history.filter((_,i)=>i!==index));
      li.append(rm);
      return li;
    }));
    $('calc-clear').hidden = !history.length;
  }
  function save(historyRows) {
    history = historyRows;
    records();
    if(!owner) try {
      if(history.length) localStorage.setItem(key,JSON.stringify(history));
      else localStorage.removeItem(key);
    } catch { $('calc-retention').textContent = 'El navegador bloqueó el guardado. Sólo se conserva en esta pestaña.'; }
  }
  $('calc-save').onclick = ()=>{
    if(!current) return;
    save([current,...history].slice(0,12));
    toast('Cálculo añadido al historial');
  };
  $('calc-clear').onclick = ()=>save([]);

  function reloadHistory() {
    history = [];
    if(!owner) try {
      const rows = JSON.parse(localStorage.getItem(key));
      if(Array.isArray(rows)) history = rows.slice(0,12).filter(row=>
        ['move','damage','chance','context'].every(k=>typeof row?.[k]==='string' && row[k].length<500));
    } catch {}
    records();
  }

  function paint(s) {
    const member = slots[s], area = $(s+'-pick');
    $(s+'-ev').querySelector('[value=team]').disabled = !member?.imported;
    if(s==='a') $('calc-moves').replaceChildren();
    $(s+'-info').textContent = '';
    if(!member) {
      area.style.removeProperty('--campo');
      area.innerHTML = '<span class="ph">Sin especie. Usa cifras manuales.</span>';
      return;
    }
    const species = data().species.get(member.species);
    const types = species.types.map(t=>t.toLowerCase());
    const habitat = habitats[types[0]] || 'pradera';
    area.style.setProperty('--campo','url("'+new URL('assets/marea/'+habitat+'.webp',document.baseURI).href+'")');
    area.innerHTML = '<img alt=""><div><div class="nm"><button class="calc-species"></button></div><div class="types">'+types.map(badge).join('')+'</div></div>';
    const link = area.querySelector('button');
    link.textContent = member.label;
    link.onclick = ()=>openModal(member.id);
    const img = area.querySelector('img');
    if(all[member.id-1] && !species.forme) {
      img.addEventListener('error',()=>{img.hidden = true});
      img.addEventListener('load',()=>{img.hidden = false});
      animInto(img,member.id,false,88);
    }
    else img.hidden = true;
    if(!member.imported) return;
    updateInfo(s);
    if(s==='a') for(const move of member.mv || []) {
      const button = document.createElement('button');
      button.textContent = ES.move[move.slug]?.n || move.n || move.slug;
      button.onclick = ()=>pickMove(move.slug);
      $('calc-moves').append(button);
    }
  }

  function updateInfo(s) {
    const member = slots[s];
    if(!member?.imported) return;
    const info = [];
    if(field(s+'-ev')==='team') info.push('EV, IV y naturaleza del equipo ('+member.nature+')');
    for(const [id,value] of [['item',member.item],['abi',member.ability]]) {
      if(value && field(s+'-'+id)==='none') info.push('Sin aplicar '+value);
    }
    $(s+'-info').textContent = info.join('. ');
  }

  function chooseGear(s,member) {
    const dex = data();
    const item = dex.items.get(member?.item || '').id;
    const ability = dex.abilities.get(member?.ability || '').id;
    for(const [key,value] of [['item',item],['abi',ability==='multiscale'?'ms':ability]]) {
      const select = $(s+'-'+key);
      select.value = [...select.options].some(o=>o.value===value) ? value : 'none';
    }
  }

  const revision = {a:0,d:0,move:0};
  async function pickMon(s,id,slot) {
    const ticket = ++revision[s];
    if(!sim) $(s+'-info').textContent = 'Cargando especie…';
    const ok = await load();
    if(ticket!==revision[s]) return;
    if(!ok) { $(s+'-info').textContent = 'No se pudo cargar la especie.';return; }
    try {
      const dex = data();
      const species = slot?.species ? dex.species.get(slot.species) :
        dex.species.all().find(p=>p.num===id && (!p.forme || p.name===p.baseSpecies));
      if(!species?.exists || species.num!==id || species.gen>dex.gen) throw Error('Elige una especie de esta generación.');
      const label = species.forme ? species.name : monName(id,species.name);
      const member = {id,label,species:species.name,imported:!!slot};
      if(slot) {
        const {rosterSets} = await import('../online/competitive.mjs');
        if(ticket!==revision[s]) return;
        const [set] = rosterSets(sim,[slot.mv?.length ? slot : {...slot,moves:['pound']}]);
        Object.assign(member,{...set,mv:slot.mv});
        $(s+'-lv').value = slot.level ?? 50;
      }
      slots[s] = member;
      $(s+'-name').value = label;
      $(s+'-ev').value = slot ? 'team' : '63';
      $(s+'-stage').value = '0';
      $(s+'-status').value = '';
      if(s==='d') $('remaining-hp').value = '';
      else $('a-hp').value = 100;
      chooseGear(s,member);
      manual.delete(s+'-stat');
      manual.delete(s+'-hp');
      paint(s);
      calc();
    } catch(error) {
      $(s+'-name').value = slots[s]?.label || '';
      message(error.message);
    }
  }

  async function pickMove(slug) {
    const ticket = ++revision.move;
    if(!await load() || ticket!==revision.move) return;
    try {
      const move = standardMove(data(),slug);
      moveId = slug;
      $('mv-name').value = ES.move[slug]?.n || slots.a?.mv?.find(m=>m.slug===slug)?.n || move.name;
      $('mv-pow').value = move.basePower;
      $('mv-type').value = move.type.toLowerCase();
      $('mv-cat').value = move.category.toLowerCase();
      $('calc-spread').value = ['allAdjacent','allAdjacentFoes'].includes(move.target) ? 'yes' : 'no';
      manual.delete('a-stat');
      manual.delete('d-stat');
      calc();
    } catch(error) {
      moveId = null;
      $('mv-name').value = '';
      $('mv-pow').value = '';
      message(error.message);
    }
  }

  function swap() {
    revision.a++; revision.d++; revision.move++;
    [slots.a,slots.d] = [slots.d,slots.a];
    for(const s of sides) $(s+'-ev').querySelector('[value=team]').disabled = !slots[s]?.imported;
    for(const name of ['stat','name','lv','ev','stage','status']) {
      const a = $('a-'+name), d = $('d-'+name);
      [a.value,d.value] = [d.value,a.value];
    }
    $('remaining-hp').value = '';
    $('a-hp').value = 100;
    manual.clear();
    for(const s of sides) {
      if(sim) chooseGear(s,slots[s]);
      paint(s);
    }
    calc();
    toast('Atacante y defensor intercambiados');
  }

  function refresh() {
    if(owner!==trainerCloud) {
      owner = trainerCloud;
      slots.a = slots.d = moveId = null;
      revision.a++; revision.d++; revision.move++;
      manual.clear();
      for(const el of root.querySelectorAll('input,select')) {
        if(el.tagName==='INPUT') el.value = el.defaultValue;
        else el.value = ([...el.options].find(o=>o.defaultSelected) || el.options[0])?.value;
      }
      for(const s of sides) paint(s);
      $('calc-spread').disabled = true;
      resetWeather();
      $('a-stat-label').textContent = 'At. especial';
      $('d-stat-label').textContent = 'Def. especial';
      reloadHistory();
      message('Elige un movimiento para ver el daño.');
    }
    for(const s of sides) {
      const select = $(s+'-team');
      select.replaceChildren(new Option('Importar de Equipos…',''));
      for(const team of [TEAM,...TEAMS]) {
        team.m.forEach((member,index)=>{
          if(!member) return;
          const name = member.species || all[member.id-1]?.es || '#'+member.id;
          const option = new Option((team===TEAM?'En edición':team.name)+' / '+(index+1)+'. '+name,String(select.length));
          option.member = member;
          select.add(option);
        });
      }
      select.disabled = select.length===1;
      if(select.disabled) select.options[0].textContent = 'Sin equipos para importar';
    }
  }

  function resetWeather() {
    const cold = $('wx').lastElementChild;
    cold.textContent = field('calc-gen')==='7'?'Granizo':'Nieve';
    cold.value = field('calc-gen')==='7'?'hail':'snowscape';
  }

  // El índice local sólo se construye si falta el catálogo de PokéAPI.
  function offline(kind) {
    if(!sim) return [];
    const dex = data();
    if(localDex?.gen!==dex.gen) localDex = {gen:dex.gen};
    if(kind==='species') return localDex.species ??= dex.species.all()
      .filter(s=>s.num>0 && s.num<=1025 && s.gen<=dex.gen && (!s.forme || s.name===s.baseSpecies))
      .map(s=>({id:s.num,es:s.name,k:norm(s.name)+'|'+s.num}));
    return localDex.moves ??= dex.moves.all()
      .filter(m=>m.gen<=dex.gen && m.category!=='Status' && !m.isZ && !m.isMax && !m.isNonstandard)
      .map(m=>({slug:m.id,n:m.name,c:m.category.toLowerCase(),t:m.type.toLowerCase(),p:m.basePower,k:norm(m.name)+'|'+m.id}));
  }
  function search(id,kind,online,render,label,choose) {
    const input = $(id);
    attach(input,q=>rank(online().length ? online() : offline(kind),q),render,label,choose);
    input.addEventListener('focus',async()=>{
      if(sim || online().length) return;
      input.setAttribute('aria-busy','true');
      const ok = await load();
      input.removeAttribute('aria-busy');
      if(ok && document.activeElement===input) input.dispatchEvent(new Event('input'));
    });
  }
  search('mv-name','moves',()=>MOVESD,
    m=>'<span class="mvn">'+esc(m.n)+'</span>'+(Object.hasOwn(TYPES,m.t)?badge(m.t):'')+
      '<span class="mvc">'+(CAT[m.c] || '')+' '+(Number.isInteger(m.p)?m.p:'')+'</span>',
    m=>m.n,m=>pickMove(m.slug));
  for(const s of sides) {
    search(s+'-name','species',()=>all,
      m=>'<img src="'+mini(m.id)+'" alt="" loading="lazy"><span class="on">'+esc(m.es)+'</span><span class="oid">#'+String(m.id).padStart(4,'0')+'</span>',
      m=>m.es,m=>pickMon(s,m.id));
    for(let n=-6;n<=6;n++) $(s+'-stage').add(new Option(n>0?'+'+n:String(n),String(n),n===0,n===0));
    for(const [value,name] of Object.entries({'':'Ninguno',brn:'Quemadura',psn:'Veneno',par:'Parálisis',slp:'Sueño',frz:'Congelación'}))
      $(s+'-status').add(new Option(name,value));
    $(s+'-team').onchange = event=>{
      const select = event.target, member = select.selectedOptions[0]?.member;
      if(member) void pickMon(s,member.id,structuredClone(member));
      select.value = '';
    };
  }
  root.addEventListener('input',event=>{
    const {id} = event.target;
    if(event.target.matches('.calc-import')) return;
    if(['a-name','d-name'].includes(id)) {
      const s = id[0];
      revision[s]++;
      slots[s] = null;
      $(s+'-ev').value = '63';
      $(s+'-item').value = $(s+'-abi').value = 'none';
      paint(s);
    }
    if(['mv-name','mv-type','mv-pow','mv-cat'].includes(id)) {
      moveId = null;
      revision.move++;
      if(id!=='mv-name') $('mv-name').value = '';
    }
    if(['a-stat','d-stat','d-hp'].includes(id)) manual.add(id);
    if(['a-ev','d-ev','a-lv','d-lv'].includes(id)) {
      manual.delete(id[0]+'-stat');
      manual.delete(id[0]+'-hp');
    }
    if(/^[ad]-(item|abi|ev)$/.test(id)) updateInfo(id[0]);
    if(id==='mv-cat') {
      manual.delete('a-stat');
      manual.delete('d-stat');
    }
    if(id==='calc-mode') $('calc-spread').disabled = field(id)!=='double';
    if(id==='calc-gen') {
      manual.clear();
      resetWeather();
      for(const s of sides) paint(s);
      if(moveId) { void pickMove(moveId); return; }
    }
    calc();
  });
  document.addEventListener('calc-library',refresh);
  $('calc-swap').onclick = swap;
  Object.assign(window,{setSide:pickMon,calc});
  refresh();
  reloadHistory();
}

if(typeof document!=='undefined') mount();
