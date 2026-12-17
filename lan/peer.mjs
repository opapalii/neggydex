// Señalización completa (sin trickle ICE): cada jugador comparte un solo código.
const VERSION=2, CHANNEL='neggydex-lan-v'+VERSION;
function decode(code,type) {
  try {
    if(code.length>32768) throw Error();
    const data=JSON.parse(atob(code.trim()));
    if(data.v!==VERSION || data.type!==type || typeof data.sdp!=='string' ||
       !/^m=application /m.test(data.sdp) || /^m=(audio|video) /m.test(data.sdp)) throw Error();
    return {type,sdp:data.sdp};
  } catch {throw Error('Código de '+(type==='offer'?'oferta':'respuesta')+' inválido. Pega el código completo.')}
}

export class LanPeer {
  constructor({open,message,closed}) {
    this.pc=new RTCPeerConnection({iceServers:[]});
    this.abort=new AbortController();
    this.pc.onconnectionstatechange=()=>{
      const state=this.pc.connectionState;
      if(state==='failed') closed('No se pudo mantener la conexión LAN.');
      if(state==='disconnected') this.deadline(closed,10000);
      if(state==='connected') clearTimeout(this.timer);
    };
    this.attach=channel=>{
      if(this.channel || channel.label!==CHANNEL) {channel.close();return}
      this.channel=channel;
      channel.onopen=()=>{clearTimeout(this.timer);open()};
      channel.onclose=()=>closed('El rival se ha desconectado.');
      channel.onerror=()=>closed('Se perdió el canal LAN.');
      channel.onmessage=({data})=>{
        try {
          if(typeof data!=='string' || data.length>65536) throw Error();
          message(JSON.parse(data));
        } catch {closed('El rival envió un mensaje inválido.')}
      };
    };
    this.pc.ondatachannel=({channel})=>this.attach(channel);
    this.closed=closed;
  }
  deadline(callback,ms) {
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>callback('Sin conexión. Comprueba que ambos dispositivos están en la misma red y crea otra partida.'),ms);
  }
  async localCode() {
    await this.pc.setLocalDescription();
    if(this.pc.iceGatheringState!=='complete') {
      const pc=this.pc, signal=this.abort.signal;
      await new Promise((resolve,reject)=>{
        const done=error=>{
          clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange',changed);
          signal.removeEventListener('abort',cancel);
          if(error) reject(error);else resolve();
        };
        const changed=()=>{if(pc.iceGatheringState==='complete') done()};
        const cancel=()=>done(Error('Conexión cancelada.'));
        const timer=setTimeout(()=>{
          if(/^a=candidate:/m.test(pc.localDescription?.sdp||'')) done();
          else done(Error('No se pudo preparar la conexión local.'));
        },15000);
        pc.addEventListener('icegatheringstatechange',changed);
        signal.addEventListener('abort',cancel);
        if(signal.aborted) cancel();else changed();
      });
    }
    const {type,sdp}=this.pc.localDescription;
    if(!/^a=candidate:/m.test(sdp)) throw Error('El navegador no ha encontrado una ruta LAN disponible.');
    return btoa(JSON.stringify({v:VERSION,type,sdp}));
  }
  offer() {
    this.attach(this.pc.createDataChannel(CHANNEL));
    return this.localCode();
  }
  async answer(code) {
    await this.pc.setRemoteDescription(decode(code,'offer'));
    return this.localCode();
  }
  async accept(code) {
    await this.pc.setRemoteDescription(decode(code,'answer'));
    if(this.channel?.readyState!=='open') this.deadline(this.closed,35000);
  }
  send(msg) {
    if(this.channel?.readyState!=='open') throw Error('El canal LAN está cerrado.');
    this.channel.send(JSON.stringify(msg));
  }
  close() {
    clearTimeout(this.timer);
    this.abort.abort();
    this.pc.onconnectionstatechange=null;
    this.pc.ondatachannel=null;
    if(this.channel) {
      this.channel.onclose=this.channel.onerror=this.channel.onmessage=this.channel.onopen=null;
      this.channel.close();
    }
    this.pc.close();
  }
}
