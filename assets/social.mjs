const $=id=>document.getElementById('social-'+id);
const visibility={online:'En Online',offline:'Desconectado',hidden:'Presencia privada'};
const flags=['public','requests','presence','invites'];
function element(tag,text,className){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  return node;
}
function action(label,fn,disabled=false){
  const button=element('button',label,'btn alt');
  button.type='button';button.disabled=disabled;button.onclick=fn;
  return button;
}

export function setupSocial(api,{visible,league,open,sprite,online}){
  const form=$('settings');
  let target='',data,version=0,readVersion=0,timer,busy=false;
  const status=text=>{$('status').textContent=text};
  const fill=settings=>Object.entries(settings).forEach(([key,value])=>{
    const field=form.elements[key];
    if(flags.includes(key))field.checked=value;
    else field.value=value;
  });
  const privacy=()=>Object.fromEntries([
    ['alias',form.elements.alias.value],['avatar',form.elements.avatar.valueAsNumber],['theme',form.elements.theme.value],
    ...flags.map(key=>[key,form.elements[key].checked])
  ]);
  const picture=(person,size=44)=>{
    const img=new Image(size,size);img.alt='';img.src=sprite(person.avatar);return img;
  };
  function identity(person){
    const panel=element('div',undefined,'social-identity'),body=element('span');
    body.append(element('strong',person.alias));
    if(person.presence){
      const state=element('span',visibility[person.presence],'social-state');
      state.dataset.presence=person.presence;body.append(state);
    }
    if(person.avatar)panel.append(picture(person));
    panel.append(body);
    return panel;
  }
  async function change(body,success){
    if(busy||!api.authenticated)return false;
    busy=true;
    const current=version;
    readVersion++;clearTimeout(timer);
    try{
      await api.changeSocial(body);
      document.dispatchEvent(new Event('trainer-social-updated'));
      if(current===version&&await refresh(body.action==='settings')&&current===version)status(success);
      return true;
    }catch(error){if(current===version)status(error.message);return false}
    finally{busy=false;if(current===version)schedule()}
  }
  const run=(type,code,success)=>change({action:type,code},success);
  function block(code){void run('block',code,'Entrenador bloqueado.')}
  function invite(code){
    if(!online()?.invite(code))status('Conéctate a Online para invitar.');
    else $('online-status').textContent='Enviando invitación…';
  }
  function copy(text){
    void navigator.clipboard.writeText(text).then(()=>status('Copiado.'),()=>status('Selecciona el código o abre tu perfil para copiar el enlace.'));
  }
  function renderList(key,people,buttons){
    $(key+'-empty').hidden=people.length!==0;
    $(key).replaceChildren(...people.map(person=>{
      const row=element('li'),controls=element('div');
      controls.append(...buttons(person));row.append(identity(person),controls);return row;
    }));
  }
  function renderOnline(message){
    if(!data||target||!visible())return;
    const info=online()?.status??{};
    $('connect').disabled=!!(info.connecting||info.busy);
    $('connect').textContent=info.connected?'Desconectar de Online':'Conectar a Online';
    $('online-status').textContent=message|| (info.connecting?'Conectando…':info.busy?'En una sala Online.':
      info.outgoing?'Invitación pendiente.':info.connected?'Conectado a Online.':'Conéctate para enviar o recibir invitaciones.');
    $('battle-invites').replaceChildren(...(info.invites??[]).map(invite=>{
      const row=element('div',undefined,'social-invite'),buttons=element('div');
      buttons.append(action('Aceptar combate',()=>online()?.reply(invite.id,true)),action('Rechazar combate',()=>online()?.reply(invite.id,false)));
      row.append(element('strong',invite.name+' te invita a combatir.'),buttons);return row;
    }));
    for(const button of $('friends').querySelectorAll('[data-invite]'))button.disabled=!info.connected||!!info.busy||!!info.outgoing;
  }
  function render(updateForm){
    $('data').hidden=false;
    $('activate').hidden=data.enabled;$('code-controls').hidden=!data.enabled;
    $('code-help').hidden=!data.enabled;$('code').value=data.code;
    $('share').hidden=!data.settings.public;
    if(updateForm)fill(data.settings);
    renderList('friends',data.friends,person=>{
      const inviteButton=person.invite?action('Invitar a combate',()=>invite(person.code)):null;
      if(inviteButton)inviteButton.dataset.invite='true';
      const profileButton=person.public?action('Ver perfil',()=>open(person.code)):null;
      return [inviteButton,profileButton,action('Quitar amigo',()=>run('remove',person.code,'Amistad retirada.')),
        action('Bloquear',()=>block(person.code))].filter(Boolean);
    });
    renderList('incoming',data.incoming,person=>[
      action('Aceptar solicitud',()=>run('accept',person.code,'Amigo añadido.')),
      action('Rechazar solicitud',()=>run('decline',person.code,'Solicitud rechazada.')),
      action('Bloquear',()=>block(person.code))
    ]);
    renderList('outgoing',data.outgoing,person=>[action('Cancelar solicitud',()=>run('cancel',person.code,'Solicitud cancelada.'))]);
    renderList('blocked',data.blocked,person=>[action('Desbloquear',()=>run('unblock',person.code,'Entrenador desbloqueado.'))]);
    renderOnline();
  }
  function renderPublic(person){
    const header=element('div',undefined,'social-profile');
    header.dataset.theme=person.theme;
    header.append(picture(person,84),element('h2',person.alias));
    $('public').replaceChildren(header);
    $('public').hidden=false;
    if(api.authenticated){
      const actions=element('div',undefined,'social-controls');
      actions.append(action('Enviar solicitud',()=>run('request',person.code,'Solicitud enviada.')),
        action('Mis amigos',()=>open('')));
      $('public').append(actions);
    }
  }
  function schedule(){
    clearTimeout(timer);
    if(!target&&data?.enabled&&api.authenticated&&visible())timer=setTimeout(()=>{
      if(visible()&&!busy&&document.visibilityState==='visible')void refresh(false,true);
      else schedule();
    },30_000);
  }
  async function refresh(updateForm=false,quiet=false){
    const current=version,read=++readVersion;
    const valid=()=>current===version&&read===readVersion;
    if(!quiet)status(target?'Cargando perfil…':'Cargando amistades…');
    try{
      if(target){
        const person=await api.socialProfile(target);
        if(valid())renderPublic(person);
      }else if(api.authenticated){
        const next=await api.social();
        if(valid()&&api.authenticated){data=next;render(updateForm)}
      }
      if(valid()&&!quiet)status('');
      return valid();
    }catch(error){if(valid()&&!quiet)status(error.message);return false}
    finally{if(valid())schedule()}
  }
  $('login').onclick=league;
  $('back').onclick=()=>target?open(''):league();
  $('refresh').onclick=()=>void refresh();
  $('activate').onclick=()=>void change({action:'settings',privacy:data.settings},'Código de amistad activo.');
  $('copy').onclick=()=>copy(data.code);
  $('share').onclick=()=>copy(location.origin+location.pathname+'#/social/'+data.code);
  $('request').onsubmit=event=>{
    event.preventDefault();
    const input=event.currentTarget.elements.code;
    void run('request',input.value.toLowerCase(),'Solicitud enviada.').then(ok=>{if(ok)input.value=''});
  };
  $('block').onsubmit=event=>{
    event.preventDefault();
    const input=event.currentTarget.elements.code;
    void run('block',input.value.toLowerCase(),'Entrenador bloqueado.').then(ok=>{if(ok)input.value=''});
  };
  form.onsubmit=event=>{
    event.preventDefault();void change({action:'settings',privacy:privacy()},'Privacidad guardada.');
  };
  $('connect').onclick=()=>{
    const connection=online();
    if(connection?.status.connected){connection.disconnect();return}
    const alias='Entrenador '+crypto.randomUUID().slice(0,8).toUpperCase();
    if(!connection?.connect(alias))status('Termina la sesión de combate actual antes de conectar.');
    else renderOnline();
  };
  document.addEventListener('trainer-social-online',({detail})=>renderOnline(detail));
  document.addEventListener('trainer-social-logout',()=>{
    version++;data=null;clearTimeout(timer);$('data').hidden=$('public').hidden=true;
    $('friends').replaceChildren();$('incoming').replaceChildren();$('outgoing').replaceChildren();$('blocked').replaceChildren();
    form.reset();$('code').value='';
  });
  return {
    show(code){
      version++;target=code;data=null;clearTimeout(timer);
      $('data').hidden=$('public').hidden=true;
      $('title').textContent=code?'Perfil de entrenador':'Amigos';
      $('login').hidden=api.authenticated||!!code;
      if(!code&&!api.authenticated){status('Inicia sesión con tu cuenta de entrenador para gestionar tus amistades.');return}
      void refresh(true);
    }
  };
}
