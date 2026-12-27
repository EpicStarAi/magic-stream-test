const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright');

test('AI panel stays isolated, handles WebRTC lifecycle and viewport (mock provider)', async () => {
  const { createMagicServer } = await import('../server.mjs');
  const server = createMagicServer({ enabled: false }).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, headless:true, args:['--no-sandbox'] });
    const page = await browser.newPage({ viewport:{width:390,height:760} });
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/live/status', route=>route.fulfill({json:{enabled:true,model:'gpt-live-1.2'}}));
    await page.route('**/api/live/session', route=>route.fulfill({status:201,json:{session:{id:'live_mock'},transport:{type:'webrtc',sdp:'answer'}}}));
    await page.addInitScript(() => {
      const state = window.mockLive = { sent:[], videos:[], mics:[], rejectScreen:false, calls:0 };
      function video() {
        const canvas = document.createElement('canvas');
        canvas.width=320; canvas.height=240;
        canvas.getContext('2d').fillRect(0,0,320,240);
        const stream = canvas.captureStream(10);
        state.videos.push(stream.getVideoTracks()[0]);
        return stream;
      }
      function mic() {
        const context = new AudioContext();
        const stream = context.createMediaStreamDestination().stream;
        state.mics.push(stream.getAudioTracks()[0]);
        return stream;
      }
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async (config)=>config.video?video():mic()});
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async ()=>{
        if(state.rejectScreen) throw new DOMException('Not allowed','NotAllowedError');
        return video();
      }});
      class Channel extends EventTarget {
        readyState='open';
        send(raw) {
          const data=JSON.parse(raw);
          state.sent.push(data);
          if(data.type==='session.close') setTimeout(()=>this.emit({type:'session.closed',usage:{seconds:5}}),20);
        }
        emit(data){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));}
        close(){this.readyState='closed';}
      }
      class Peer extends EventTarget {
        constructor(){super();state.calls++;this.iceGatheringState='complete';this.connectionState='connected';}
        addTrack(track){this.audioTrack=track;}
        addTransceiver(){
          const sender = { track:null, async replaceTrack(track){sender.track=track; state.videoSender=sender;} };
          return {currentDirection:'sendonly',sender};
        }
        createDataChannel(label){state.label=label; return state.channel=new Channel();}
        async createOffer(){return {type:'offer',sdp:'mock'};}
        async setLocalDescription(o){this.localDescription=o;}
        async setRemoteDescription(){queueMicrotask(()=>state.channel.emit({type:'session.started',session:{id:'live_mock'}}));}
        close(){this.connectionState='closed';}
      }
      window.RTCPeerConnection=Peer;
    });
    await page.goto(base+'/?admin=1');
    await page.locator('#aiLive summary').click();
    await page.waitForFunction(()=>!document.getElementById('liveStart').disabled);
    assert.equal(await page.locator('#liveState').textContent(),'ГОТОВ');
    assert.equal(await page.evaluate(()=>mockLive.calls),0);
    // On a narrow screen the admin itself scrolls; it still exposes all existing controls.
    assert.ok(await page.locator('#admList .adm-scene').count() >= 30);
    const before=await page.evaluate(()=>window.__player.state());
    await page.locator('#liveStart').click();
    await page.waitForFunction(()=>document.getElementById('liveState').textContent==='LIVE');
    assert.equal(await page.evaluate(()=>mockLive.calls),1);
    assert.equal(await page.evaluate(()=>mockLive.label),'oai-events');
    assert.ok(await page.evaluate(()=>mockLive.sent.some(e=>e.type==='session.thinking.append'&&e.content.includes('goalMax'))));
    await page.evaluate(()=>{mockLive.channel.emit({type:'session.input_transcript.delta',start_ms:1,delta:'Привет'});mockLive.channel.emit({type:'session.output_transcript.delta',start_ms:2,delta:'Слышу вас'});});
    assert.equal(await page.locator('#liveUserText').textContent(),'Привет');
    assert.equal(await page.locator('#liveAiText').textContent(),'Слышу вас');
    await page.locator('#liveScreen').click();
    await page.waitForFunction(()=>document.getElementById('liveScreen').getAttribute('aria-pressed')==='true');
    assert.equal(await page.evaluate(()=>mockLive.videoSender.track.readyState),'live');
    await page.locator('#liveCamera').click();
    await page.waitForFunction(()=>document.getElementById('liveCamera').getAttribute('aria-pressed')==='true');
    assert.equal(await page.evaluate(()=>mockLive.videos[0].readyState),'ended');
    assert.equal(await page.evaluate(()=>mockLive.calls),1);
    // Denying a different source leaves the current source active.
    await page.evaluate(()=>mockLive.rejectScreen=true);
    await page.locator('#liveScreen').click();
    await page.waitForFunction(()=>document.getElementById('liveVision').textContent.includes('Предыдущий'));
    assert.equal(await page.evaluate(()=>mockLive.videoSender.track.readyState),'live');
    // The browser itself may end sharing.
    await page.evaluate(()=>{const t=mockLive.videoSender.track;t.stop();t.dispatchEvent(new Event('ended'));});
    await page.waitForFunction(()=>document.getElementById('liveVision').textContent==='Зрение: выключено');
    assert.equal(await page.evaluate(()=>mockLive.videoSender.track),null);
    await page.locator('#liveMic').click();
    assert.equal(await page.evaluate(()=>mockLive.mics[0].enabled),false);
    await page.locator('#liveSync').click();
    assert.ok(await page.evaluate(()=>mockLive.sent.filter(e=>e.type==='session.thinking.append').length>=2));
    // Close the admin — the session finalizes and all capture tracks stop.
    await page.locator('#adminClose').click();
    await page.waitForFunction(()=>document.getElementById('liveState').textContent==='ВЫКЛ');
    assert.equal(await page.evaluate(()=>mockLive.mics[0].readyState),'ended');
    assert.ok(await page.evaluate(()=>mockLive.sent.some(e=>e.type==='session.close')));
    const after=await page.evaluate(()=>window.__player.state());
    assert.deepEqual(after.queue,before.queue);
    assert.equal(after.goal,before.goal);
    assert.deepEqual(errors,[]);
    // OBS view must not surface a Live panel or attempt a connection.
    await page.goto(base+'/?obs=1');
    assert.equal(await page.locator('#aiLive').isVisible(),false);
    assert.equal(await page.evaluate(()=>mockLive.calls),0);
  } finally {
    if(browser) await browser.close();
    server.closeAllConnections();
    await new Promise(r=>server.close(r));
  }
});
