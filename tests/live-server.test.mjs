import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMagicServer } from '../server.mjs';
const sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\nm=video 9 UDP/TLS/RTP/SAVPF 102\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';

async function withServer(options, fn) {
  const server = createMagicServer(options).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  try { await fn(origin); }
  finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
}
const post = (o, body = { sdp }, origin = o) => fetch(o + '/api/live/session', {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});
test('disabled by default, no provider traffic', async () => {
  let calls = 0;
  await withServer({ enabled: false, apiKey: 'dummy', fetchImpl: async () => { calls++; } }, async o => {
    assert.equal((await (await fetch(o + '/api/live/status')).json()).enabled,false);
    assert.equal((await post(o)).status,503);
    assert.equal(calls,0);
  });
});
test('requires same origin and valid offer; forwards exact documented request; strips other provider data', async () => {
  let calls = 0;
  await withServer({ enabled: true, apiKey: 'dummy-key', cooldownMs: 15000, fetchImpl: async (url, opts) => {
    calls++;
    assert.equal(url,'https://api.openai.com/v1/live/sessions');
    assert.equal(opts.headers.Authorization,'Bearer dummy-key');
    const request = JSON.parse(opts.body);
    assert.equal(request.session.model,'gpt-live-1.2');
    assert.equal(request.transport.type,'webrtc');
    assert.equal(request.transport.sdp,sdp);
    return Response.json({ session: { id: 'live_test', secret: 'hidden' }, transport: { type: 'webrtc', sdp: 'answer' }, secret: 'hidden' }, { status: 201 });
  }}, async o => {
    assert.equal((await post(o,{sdp},'https://evil.example')).status,403);
    assert.equal((await post(o,{sdp:'bad'})).status,400);
    assert.equal((await post(o,{sdp:'x'.repeat(70000)})).status,413);
    const good = await post(o);
    assert.equal(good.status,201);
    assert.deepEqual(await good.json(),{session:{id:'live_test'},transport:{type:'webrtc',sdp:'answer'}});
    assert.equal((await post(o)).status,429);
    assert.equal(calls,1);
  });
});
test('rejects nonlocal Host header and does not expose secrets/server files', async () => {
  await withServer({ enabled: false }, async o => {
    assert.equal(await new Promise((ok,fail)=>{
      import('node:http').then(({get}) => get(o + '/api/live/status',{headers:{Host:'evil.example'}},r=>{r.resume(); ok(r.statusCode);}).on('error',fail));
    }),403);
    for (const path of ['/.env','/server.mjs','/README-LIVE.md','/tests/live-server.test.mjs']) assert.equal((await fetch(o + path)).status,404);
    assert.equal((await fetch(o + '/?admin=1')).status,200);
    assert.equal((await fetch(o + '/live-panel.js')).status,200);
  });
});
test('provider authorization error gives actionable message and never leaks provider response', async () => {
  await withServer({enabled:true,apiKey:'dummy',fetchImpl:async()=>Response.json({key:'secret'}, {status:401})}, async o => {
    const r=await post(o);
    assert.equal(r.status,502);
    const body=await r.text();
    assert.match(body,/Нет доступа/);
    assert.doesNotMatch(body,/secret/);
  });
});
test('static byte ranges preserve clip streaming',async () => {
  const dir=await mkdtemp(join(tmpdir(),'magic-test-'));
  try {
    const {mkdir}=await import('node:fs/promises');
    await mkdir(join(dir,'video'));
    await writeFile(join(dir,'video','test.mp4'),Buffer.from([0,1,2,3,4,5,6,7]));
    await withServer({root:dir}, async o => {
      const r=await fetch(o+'/video/test.mp4',{headers:{Range:'bytes=2-4'}});
      assert.equal(r.status,206);
      assert.equal(r.headers.get('content-range'),'bytes 2-4/8');
      assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[2,3,4]);
      assert.equal((await fetch(o+'/video/test.mp4',{headers:{Range:'bytes=99-100'}})).status,416);
      assert.equal((await fetch(o+'/video/test.mp4',{method:'HEAD'})).headers.get('content-length'),'8');
    });
  } finally { await rm(dir,{recursive:true,force:true}); }
});
