import {formats} from '../online/competitive.mjs';

const labels = {
  registration_open:'Inscripción abierta', running:'En curso', completed:'Finalizado', cancelled:'Cancelado',
  organizer:'Organización', registered:'Inscrito', confirmed:'Equipo confirmado', locked:'Equipo bloqueado',
  withdrawn:'Baja definitiva', expired:'Sin confirmar', waiting_opponents:'Pendiente de rival',
  queued:'En cola', bye:'Pase libre', decided:'Resultado final', void:'Sin ganador',
  check_in:'Confirmación de presencia', admitting:'Plazas reservadas', playing:'En combate',
  between_games:'Entre partidas', saving:'Guardando el resultado', paused:'Pausa técnica',
  awaiting_schedule:'Pendiente de nueva fecha', scheduled:'Programado',
  waiting_turn:'Esperando al cruce anterior', waiting_capacity:'Esperando dos plazas en Arena',
  resign:'Serie concedida', no_show:'Incomparecencia', withdrawal:'Baja', choice_timeout:'Tiempo agotado',
  abandonment:'Desconexión', unavailable:'Cruce no disponible'
};
const label = key => labels[key] ?? 'Pendiente';
const format = t => (formats[t.format]?.name ?? t.format)+' · BO'+t.bestOf;
const date = value => new Date(value).toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'});
const time = value => new Date(value).toLocaleTimeString('es-ES');
const node = (tag,text,cls) => {
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
function button(text,click,cls){
  const b=node('button',text,cls);
  b.type='button';
  b.onclick=click;
  return b;
}
const mine = t => t.entry?.state==='locked' && t.state==='running' &&
  t.bracket?.rounds.flat().find(s=>s.slots.every(Boolean)&&s.slots.includes(t.entry.id)&&!['decided','void','bye'].includes(s.state));
const alias = (t,id) => !id?'Por decidir':id===t.entry?.id?'Tú':
  t.bracket.entrants.find(e=>e.id===id)?.alias ?? 'Participante';
function summary(t){
  const head=node('article',null,'cup-event');
  head.append(node('strong',label(t.state),'cup-phase'),node('h3',t.name),node('p',format(t)),
    node('p',t.confirmedCount+' confirmados · '+t.registeredCount+' de '+t.capacity+' plazas ocupadas'),
    node('p',(t.state==='registration_open'?'Cierre · '+date(t.closesAt):'Inicio · '+date(t.startsAt))));
  if(t.participation)head.append(node('b',label(t.participation)));
  return head;
}

function bracket(t){
  const area=node('section',null,'cup-bracket');
  const rounds=t.bracket.rounds;
  const tabs=node('div',null,'cup-tabs'),grid=node('div',null,'cup-rounds');
  const select=i=>{
    for(const [j,col] of [...grid.children].entries()){
      col.classList.toggle('cup-current',i===j);
      tabs.children[j].setAttribute('aria-pressed',String(i===j));
    }
  };
  rounds.forEach((matches,i)=>{
    const title=['Final','Semifinales','Cuartos','Octavos'][rounds.length-1-i] || 'Ronda '+(i+1);
    tabs.append(button(title,()=>select(i)));
    const col=node('section'),list=node('ol');
    col.append(node('h4',title),list);
    grid.append(col);
    for(const s of matches){
      const game=node('li',null,s.slots.includes(t.entry?.id)?'cup-own':'');
      game.dataset.series=s.id;
      const reason=['void','decided'].includes(s.state)&&Object.hasOwn(labels,s.reason)?s.reason:s.state;
      game.append(node('small',s.id+' · '+label(reason)));
      s.slots.forEach((id,j)=>{
        const row=node('div',null,id&&id===s.winner?'cup-win':'');
        const text=!id&&s.state==='bye'?'Sin rival':alias(t,id);
        row.append(node('span',text+(id&&id===s.winner?' ✓':'')),node('b',s.score?.[j]??'–'));
        game.append(row);
      });
      list.append(game);
    }
  });
  const active=mine(t);
  select(Math.max(0,rounds.findIndex(row=>row.includes(active))));
  area.append(node('h3','Cuadro de eliminación'),tabs,grid);
  if(t.state==='completed')area.prepend(node('p',t.champion?'Campeón · '+alias(t,t.champion):'El torneo terminó sin campeón.'));
  return area;
}

export function setupTournaments(client,enter){
  const body=document.getElementById('cup-body'),notice=document.getElementById('cup-notice');
  const request=client.tournaments;
  let epoch=0,timer,busy=false,current=null,history=false;
  const announce=text=>{if(notice.textContent!==text)notice.textContent=text};
  function stop(){
    ++epoch;
    clearTimeout(timer);
    busy=false;
    current=null;
    body.removeAttribute('inert');
    body.removeAttribute('aria-busy');
  }
  function show(...children){
    body.replaceChildren(...children);
    document.getElementById('cup-title').focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  async function run(task){
    if(busy)return;
    const token=++epoch;
    clearTimeout(timer);
    busy=true;
    body.inert=true;
    body.setAttribute('aria-busy','true');
    announce('Consultando la Liga…');
    try{
      const paint=await task(()=>token===epoch);
      if(token!==epoch)return;
      announce('');
      paint?.();
    }catch(error){
      if(token!==epoch)return;
      announce(error.message||'La solicitud ha fallado. Vuelve a intentarlo.');
      if(!body.children.length)body.append(button('Reintentar',()=>list(history)));
    }finally{
      if(token===epoch){
        busy=false;
        body.inert=false;
        body.removeAttribute('aria-busy');
        if(current?.series)timer=setTimeout(poll,8000);
      }
    }
  }
  function list(own=false){
    history=own;
    run(async()=>{
      let result;
      try{result=await request(own?'/history':'')}
      catch(e){
        if(!own&&e.status===404)return ()=>{
          current=null;
          show(node('h3','Torneos aún no disponibles'),node('p','La Liga todavía no admite inscripciones en este servidor.'),button('Actualizar',()=>list()));
        };
        throw e;
      }
      return ()=>{
        current=null;
        const nav=node('div',null,'cup-nav');
        nav.append(button('Públicos',()=>list(),own?'':'cup-primary'),button('Mis torneos',()=>list(true),own?'cup-primary':''),
          button('Actualizar',()=>list(own)));
        const content=node('div',null,'cup-list');
        const events=node('section');
        events.append(node('h3',own?'Historial reciente':'Cartelera'));
        if(!result.tournaments.length)events.append(node('p',own?'Todavía no tienes participaciones recientes.':'No hay torneos públicos ahora mismo.'));
        for(const t of result.tournaments){
          const card=summary(t);
          card.append(button('Ver torneo',()=>detail(t.id),'cup-primary'));
          events.append(card);
        }
        content.append(events);
        if(!own){
          const form=node('form'),code=node('input'),field=node('label','Código privado');
          code.required=true;code.maxLength=12;code.minLength=12;code.pattern='[a-zA-Z2-7]{12}';
          code.placeholder='12 caracteres';code.autocomplete='off';code.spellcheck=false;
          code.oninput=()=>{code.value=code.value.toUpperCase()};
          field.append(code);
          form.append(node('h3','Por invitación'),field,node('p','Al continuar te inscribirás en el torneo privado.'),node('button','Inscribirme con código','cup-primary'));
          form.onsubmit=e=>{
            e.preventDefault();
            run(async valid=>{
              const {id}=await request('/join',{code:code.value.toUpperCase()});
              if(valid()){code.value='';history=true;return read(id,valid)}
            });
          };
          content.append(form);
        }
        show(nav,content);
      };
    });
  }
  const detail=id=>run(valid=>read(id,valid));
  async function read(id,valid){
    const t=await request('/'+id);
    if(!valid())return;
    const series=mine(t);
    const teams=t.state==='registration_open'&&t.entry?.state==='registered'?(await client.library()).teams:[];
    return ()=>render(t,series,teams);
  }
  function render(t,series,teams){
    const base='/'+t.id;
    function change(action,data={}){
      run(async valid=>{
        await request(base+'/'+action,data);
        if(valid())return read(t.id,valid);
      });
    }
    const nav=node('div',null,'cup-nav'),panel=node('section',null,'cup-entry');
    nav.append(button('← Volver',()=>list(history)),button('Actualizar',()=>detail(t.id)));
    panel.append(node('h3',t.entry?label(t.entry.state):'Participación'));
    if(t.entry)panel.append(node('p',t.entry.alias));
    current={t,series};
    if(t.state==='registration_open'){
      panel.append(node('p','Inicio · '+date(t.startsAt)));
      if(!t.entry&&t.visibility==='public'){
        if(t.registeredCount<t.capacity)panel.append(button('Inscribirme',()=>change('register'),'cup-primary'));
        else panel.append(node('p','Todas las plazas están ocupadas.'));
      }else if(t.entry?.state==='registered'){
        const saved=teams.filter(team=>team.m.some(Boolean));
        if(!saved.length)panel.append(node('p','Guarda un equipo en tu biblioteca y actualiza esta vista para confirmar.'));
        else{
          const field=node('label','Equipo de la biblioteca'),select=node('select');
          for(const team of saved)select.append(new Option(team.name+' · '+team.m.filter(Boolean).length,team.id));
          field.append(select);
          panel.append(field,node('p','La Liga valida y guarda una copia. Podrás cambiarla hasta el cierre.'),
            button('Confirmar equipo',()=>change('confirm',{teamId:select.value}),'cup-primary'));
        }
      }else if(t.entry?.state==='confirmed'){
        panel.append(node('p','Plaza confirmada. La copia se bloqueará al cerrar la inscripción.'),
          button('Cambiar equipo',()=>change('unconfirm')));
      }
      if(['registered','confirmed'].includes(t.entry?.state)){
        const cancel=node('details');
        cancel.append(node('summary','Darme de baja'),node('p','La baja es definitiva. No podrás volver a inscribirte.'),
          button('Confirmar baja',()=>change('withdraw')));
        panel.append(cancel);
      }
    }else if(series){
      const other=series.slots.find(id=>id!==t.entry.id);
      panel.append(node('h4','Contra '+alias(t,other)));
      current.path=base+'/arena/'+series.id;
      current.status=node('div',null,'cup-status');
      current.status.setAttribute('role','status');
      const sheets=node('details'),head=node('summary','Hojas de equipo abiertas');
      sheets.append(head);
      sheets.ontoggle=()=>{
        if(!sheets.open){sheets.replaceChildren(head);return}
        run(async()=>{
          const data=await request(base+'/sheets/'+series.id);
          return ()=>{
            if(!sheets.open)return;
            sheets.replaceChildren(head);
            for(const sheet of data.sheets){
              sheets.append(node('h4',alias(t,sheet.entryId)));
              for(const mon of sheet.team){
                const row=node('div',null,'cup-set');
                row.append(node('b',mon.species),node('p',[mon.ability,mon.item,mon.teraType&&'Tera '+mon.teraType].filter(Boolean).join(' · ')),
                  node('p',mon.moves.join(' / ')));
                sheets.append(row);
              }
            }
          };
        });
      };
      panel.append(current.status,sheets);
      current.status.textContent='Consultando el turno…';
      queueMicrotask(poll);
    }else if(t.state==='running'){
      const lost=t.bracket.rounds.flat().some(s=>s.slots.includes(t.entry?.id)&&['void','decided'].includes(s.state)&&s.winner!==t.entry.id);
      panel.append(node('p',lost?'Tu participación ha terminado.':t.entry?.state==='locked'?'Esperando al próximo rival. Actualiza para consultar el cuadro.':'Sigue los resultados en el cuadro.'));
    }else panel.append(node('p',t.state==='cancelled'?'Este torneo se ha cancelado.':'La competición ha terminado.'));
    const columns=node('div',null,'cup-list');
    columns.append(summary(t),panel);
    show(nav,columns,...(t.bracket?[bracket(t)]:[]));
  }
  function update(c,data){
    const text=label(data.state)+' · '+data.score.join(' – ')+(data.until?' · hasta '+time(data.until):'');
    if(c.last===JSON.stringify(data))return;
    c.last=JSON.stringify(data);
    const game=Array.from(body.querySelectorAll('li[data-series]')).find(el=>el.dataset.series===c.series.id);
    if(game){
      game.querySelector('small').textContent=c.series.id+' · '+label(data.state);
      game.querySelectorAll('b').forEach((el,i)=>{el.textContent=data.score[i]});
    }
    const status=c.status;
    status.replaceChildren(node('strong',text));
    if(data.state==='check_in'){
      if(data.present)status.append(node('p','Presencia confirmada. Esperando al rival.'));
      else status.append(button('Confirmar presencia',()=>run(async valid=>{
        await request(c.path+'/check-in',{});
        if(!valid())return;
        const next=await request(c.path);
        return ()=>update(c,next);
      }),'cup-primary'));
    }else if(data.connected)status.append(node('p','Ya estás conectado a la Arena.'));
    else if(data.until&&(data.state==='admitting'||['playing','between_games'].includes(data.state))){
      status.append(button(data.state==='admitting'?'Entrar en Arena':'Reconectar',()=>run(async()=>{
        if(!await enter(c.t.id,c.series.id))throw Error('Termina el combate actual antes de entrar.');
      }),'cup-primary'));
    }
  }
  async function poll(){
    clearTimeout(timer);
    if(!current?.series||busy)return;
    const token=epoch,c=current;
    if(document.hidden){timer=setTimeout(poll,8000);return}
    try{
      const next=await request(c.path);
      if(token!==epoch)return;
      update(c,next);
      if(c.failed){announce('Conexión recuperada.');c.failed=false}
    }catch(error){
      if(token!==epoch)return;
      if(error.status===404||error.status===409){
        // Una serie puede terminar entre el detalle y el sondeo. No encadenar
        // recargas si la Arena sigue sin estar disponible al releer el cuadro.
        run(async valid=>{
          const next=await request('/'+c.t.id);
          if(!valid())return;
          const series=mine(next);
          if(series?.id===c.series.id)return ()=>{
            c.failed=true;
            c.status.textContent='Turno no disponible. Actualiza el cuadro para reintentar.';
            c.series=null;
          };
          return ()=>render(next,series,[]);
        });
        return;
      }
      c.failed=true;
      announce('No se pudo actualizar el turno. Se volverá a intentar.');
    }
    if(token===epoch)timer=setTimeout(poll,c.failed?20000:8000);
  }
  return {open:()=>list(),stop};
}
