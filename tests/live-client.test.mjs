/* Dependency-free client test with a simulated browser/RTC transport. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
const source = await readFile(new URL('../live-panel.js',import.meta.url),'utf8');
const flush = async () => { for(let i=0;i<6;i++) await new Promise(r=>setImmediate(r)); };

function environment({ obs=false, disabled=false, rejectMic=false } = {}) {
  class Element extends EventTarget {
    constructor(){ super(); this.disabled=false; this.hidden=false; this.open=false; this.dataset={}; this.attrs={}; this.checked=true; this.textContent=''; this.scrollHeight=0; }
    setAttribute(k,v){this.attrs[k]=v;}
    play(){return Promise.resolve();}
    pause(){}
    click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
  }
  class Track extends EventTarget {
    constructor(kind){super();this.kind=kind;this.readyState='live';this.enabled=true;}
    stop(){this.readyState='ended';}
    end(){this.stop();this.dispatchEvent(new Event('ended'));}
  }
  class Stream {
    constructor(tracks){this.tracks=tracks;}
    getTracks(){return this.tracks;}
    getVideoTracks(){return this.tracks.filter(t=>t.kind==='video');}
    getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio');}
  }
  const element = id => elements[id] ??= new Element();
  const elements={};
  const state={ sent:[], peers:[], tracks:[], requests:0, rejectScreen:false };
  function capture(kind){
    const t=new Track(kind);state.tracks.push(t);return new Stream([t]);
  }
  class Channel extends EventTarget {
    readyState='open';
    send(raw){const obj=JSON.parse(raw);state.sent.push(obj);if(obj.type==='session.close')queueMicrotask(()=>this.emit({type:'session.closed',usage:{seconds:3}}));}
    emit(data){const e=new Event('message');e.data=JSON.stringify(data);this.dispatchEvent(e);}
    close(){this.readyState='closed';}
  }
  class Peer extends EventTarget {
    iceGatheringState='complete';
    connectionState='connected';
    constructor(){super();state.peers.push(this);}
    addTrack(track){this.mic=track;}
    addTransceiver(){const sender={track:null,replaceTrack:async track=>{sender.track=track;}};this.sender=sender;return {currentDirection:'sendonly',sender};}
    createDataChannel(name){this.label=name;return this.channel=new Channel();}
    async createOffer(){return {type:'offer',sdp:'offer'};}
    async setLocalDescription(offer){this.localDescription=offer;}
    async setRemoteDescription(){queueMicrotask(()=>this.channel.emit({type:'session.started'}));}
    close(){this.connectionState='closed';}
  }
  const win=new EventTarget();
  Object.assign(win,{isSecureContext:true,RTCPeerConnection:Peer,__player:{state:()=>({current:'idle',queue:['s1'],goal:4,autoPrompts:true,cleanScreen:false})}});
  let adminObserver;
  const context=vm.createContext({
    window:win, document:{getElementById:element,body:{classList:{contains:n=>obs&&n==='obs'}},baseURI:'http://localhost:8766/'},
    location:{search:''}, URL, URLSearchParams, crypto:webcrypto, RTCPeerConnection:Peer, MediaStream:Stream,
    navigator:{mediaDevices:{
      getUserMedia:async o=>{if(!o.video&&rejectMic)throw new DOMException('Denied','NotAllowedError');return capture(o.video?'video':'audio');},
      getDisplayMedia:async()=>{if(state.rejectScreen)throw new Error('Denied');return capture('video');}
    }},
    fetch:async url=>{state.requests++;return String(url).endsWith('/status')?Response.json({enabled:!disabled}):Response.json({session:{id:'live_mock'},transport:{sdp:'answer'}},{status:201});},
    AbortController,AbortSignal,performance,MutationObserver:class {constructor(cb){adminObserver=cb;} observe(){}},
    setTimeout,clearTimeout,setInterval,clearInterval
  });
  element('aiLive').open=false;
  vm.runInContext(source,context);
  return {element,state,win,open(){element('aiLive').open=true;element('aiLive').dispatchEvent(new Event('toggle'));},closeAdmin(){element('admin').hidden=true;adminObserver?.();}};
}
test('client connects, updates context/captions, swaps video, survives source denial, mutes, and releases all tracks', async ()=> {
  const e=environment();
  e.open();await flush();
  assert.equal(e.element('liveStart').disabled,false);
  e.element('liveStart').click();await flush();
  assert.equal(e.element('liveState').textContent,'LIVE');
  const peer=e.state.peers[0];
  assert.equal(peer.label,'oai-events');
  assert.ok(e.state.sent.some(x=>x.type==='session.thinking.append'&&x.content.includes('goalMax')));
  peer.channel.emit({type:'session.input_transcript.delta',start_ms:1,delta:'Привет'});
  peer.channel.emit({type:'session.output_transcript.delta',start_ms:2,delta:'Слышу вас'});
  assert.equal(e.element('liveUserText').textContent,'Привет');
  assert.equal(e.element('liveAiText').textContent,'Слышу вас');
  e.element('liveScreen').click();await flush();
  const screen=peer.sender.track;
  assert.equal(screen.readyState,'live');
  assert.equal(e.element('liveScreen').attrs['aria-pressed'],'true');
  e.element('liveCamera').click();await flush();
  const camera=peer.sender.track;
  assert.notEqual(screen,camera);
  assert.equal(screen.readyState,'ended');
  assert.equal(e.state.peers.length,1);
  e.state.rejectScreen=true;e.element('liveScreen').click();await flush();
  assert.equal(peer.sender.track,camera);
  assert.match(e.element('liveVision').textContent,/Предыдущий/);
  camera.end();await flush();
  assert.equal(peer.sender.track,null);
  assert.equal(e.element('liveVision').textContent,'Зрение: выключено');
  e.element('liveMic').click();
  assert.equal(peer.mic.enabled,false);
  e.element('liveSync').click();
  assert.ok(e.state.sent.filter(x=>x.type==='session.thinking.append').length>=2);
  e.closeAdmin();await flush();
  assert.equal(e.element('liveState').textContent,'ВЫКЛ');
  assert.ok(e.state.sent.some(x=>x.type==='session.close'));
  assert.ok(e.state.tracks.every(t=>t.readyState==='ended'));
  assert.equal(peer.connectionState,'closed');
});
test('disabled backend never opens microphone or RTC',async()=>{
  const e=environment({disabled:true});e.open();await flush();
  assert.equal(e.element('liveStart').disabled,true);
  assert.equal(e.state.tracks.length,0);
  assert.equal(e.state.peers.length,0);
});
test('OBS mode never probes or opens a session',async()=>{
  const e=environment({obs:true});e.open();await flush();
  assert.equal(e.state.requests,0);
  assert.equal(e.state.peers.length,0);
});
test('microphone denial cleans up and leaves retry available',async()=>{
  const e=environment({rejectMic:true});e.open();await flush();
  e.element('liveStart').click();await flush();
  assert.equal(e.element('liveState').textContent,'ОШИБКА');
  assert.equal(e.element('liveStart').disabled,false);
  assert.equal(e.state.peers.length,0);
});
