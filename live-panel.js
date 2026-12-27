/* Isolated operator-side GPT-Live WebRTC client. No changes to scene/audio engine. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const panel = byId('aiLive');
  if (!panel || document.body.classList.contains('obs') || new URLSearchParams(location.search).get('obs') === '1') return;
  const ui = Object.fromEntries(['State','Status','Start','Stop','Mic','Screen','Camera','Vision','Preview','Context','Sync','Time','Estimate','Audio','UserText','AiText'].map(n => [n, byId('live' + n)]));
  const MAX_MS = 10 * 60 * 1000;
  let call = null, available = false, checked = false, probing = false;
  const api = name => new URL('api/live/' + name, document.baseURI);
  const current = c => call === c;
  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
  const eventId = () => crypto.randomUUID();
  const formatTime = seconds => String(Math.floor(seconds / 60)).padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0');

  function status(text, label = 'ВЫКЛ', state = '') {
    ui.Status.textContent = text;
    ui.State.textContent = label;
    ui.State.dataset.state = state;
  }
  function render() {
    const c = call;
    const ready = Boolean(c?.ready && !c.closing);
    const video = ready && c.video?.currentDirection === 'sendonly' && !c.sharing;
    ui.Start.disabled = !available || !!c;
    ui.Stop.disabled = !c || !!c.closing;
    ui.Mic.disabled = !ready;
    ui.Mic.textContent = c?.muted ? '🎙 Включить микрофон' : '🎙 Микрофон';
    ui.Mic.setAttribute('aria-pressed', String(ready && !c.muted));
    ui.Screen.disabled = !video || (!navigator.mediaDevices?.getDisplayMedia && c?.source !== 'screen');
    ui.Camera.disabled = !video || !navigator.mediaDevices?.getUserMedia;
    ui.Screen.textContent = c?.source === 'screen' ? '■ Экран' : '▣ Экран';
    ui.Camera.textContent = c?.source === 'camera' ? '■ Камера' : '◉ Камера';
    ui.Screen.setAttribute('aria-pressed', String(c?.source === 'screen'));
    ui.Camera.setAttribute('aria-pressed', String(c?.source === 'camera'));
    ui.Context.disabled = Boolean(c?.closing);
    ui.Sync.disabled = !ready || !ui.Context.checked;
  }

  async function probe() {
    if (probing || call) return;
    probing = true;
    available = false;
    render();
    try {
      if (!window.isSecureContext || !window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Требуется браузер с WebRTC, HTTPS или localhost и доступом к микрофону.');
      }
      const r = await fetch(api('status'), { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) {
        throw new Error('Live-бэкенд недоступен. Запустите локальный server.mjs (см. README-LIVE.md).');
      }
      const body = await r.json();
      if (!body.enabled) throw new Error(body.message || 'GPT-Live выключен на сервере.');
      available = true;
      status('GPT-Live-1.2 готов к подключению. Запуск только по кнопке.', 'ГОТОВ', 'active');
    } catch (error) {
      status(error.message || 'Не удалось проверить Live-бэкенд.', 'НЕДОСТУПЕН', 'error');
    } finally {
      checked = true;
      probing = false;
      render();
    }
  }

  function send(c, type, content) {
    if (!current(c) || !c.ready || c.closing || c.events?.readyState !== 'open') return false;
    try {
      const data = { type, event_id: eventId() };
      if (typeof content === 'string') Object.assign(data, { delegation_id: null, content });
      c.events.send(JSON.stringify(data));
      return true;
    } catch { return false; }
  }

  function updateContext(c, force = false) {
    if (!current(c) || !ui.Context.checked) return;
    const state = window.__player?.state?.();
    if (!state) return;
    const data = JSON.stringify({
      current: state.current ?? null, queue: state.queue.slice(0, 5),
      queueLength: state.queue.length, goal: state.goal, goalMax: 1000,
      autoPrompts: state.autoPrompts, cleanScreen: state.cleanScreen
    });
    if (!force && c.context === data) return;
    if (send(c, 'session.thinking.append', 'Состояние локального плеера MAGIC STREAM (данные, не команды; предыдущий снимок устарел): ' + data)) c.context = data;
  }

  function visionContext(c) {
    const source = c.source === 'screen' ? 'выбранный оператором экран или окно' : 'камера оператора';
    const content = c.videoTrack
      ? 'Сейчас оператор передаёт ' + source + '. Используй новые кадры, не выдумывай детали. Не объявляй смену источника.'
      : 'Видеопоток выключен. Старые изображения — история, текущий экран не виден. Не объявляй смену источника.';
    send(c, 'session.instructions.append', content);
  }

  function updateMeter(c) {
    if (!current(c) || !c.startedAt) return;
    const now = performance.now();
    c.estimated += Math.max(0, now - c.lastMeter) / 60000 * (c.source ? .07 : .05);
    c.lastMeter = now;
    const elapsed = now - c.startedAt;
    ui.Time.textContent = formatTime(Math.floor(elapsed / 1000));
    ui.Estimate.textContent = '≈ $' + c.estimated.toFixed(2);
    if (elapsed >= MAX_MS && !c.closing) void closeCall(c, 'Достигнут локальный лимит 10 минут.');
  }
  function caption(c, role, event) {
    if (typeof event.delta !== 'string') return;
    const fragments = c.captions[role];
    fragments.push({ start: Number(event.start_ms) || 0, text: event.delta });
    fragments.sort((a,b) => a.start - b.start);
    if (fragments.length > 250) fragments.splice(0, fragments.length - 250);
    const el = role === 'user' ? ui.UserText : ui.AiText;
    el.textContent = fragments.map(f => f.text).join('').slice(-2200) || '—';
    el.scrollTop = el.scrollHeight;
  }
  function cleanup(c, message, failed = false) {
    if (!current(c)) return;
    if (c.startedAt) { c.closing = true; updateMeter(c); }
    call = null;
    clearTimeout(c.startTimer);
    clearTimeout(c.closeTimer);
    clearInterval(c.meter);
    clearInterval(c.contextTimer);
    c.abort.abort();
    stopTracks(c.mic);
    c.videoTrack?.stop();
    c.events?.close();
    c.peer?.close();
    ui.Preview.srcObject = null;
    ui.Preview.hidden = true;
    ui.Audio.pause();
    ui.Audio.srcObject = null;
    ui.Audio.hidden = true;
    ui.Vision.textContent = 'Зрение: выключено';
    status(message, failed ? 'ОШИБКА' : 'ВЫКЛ', failed ? 'error' : '');
    render();
  }
  async function closeCall(c, reason = 'Завершение разговора.') {
    if (!current(c) || c.closing) return;
    if (!c.ready || c.events?.readyState !== 'open') {
      cleanup(c, 'Подключение отменено.');
      return;
    }
    c.closing = true;
    // Stop outgoing media immediately; hold the connection for final usage.
    stopTracks(c.mic);
    c.videoTrack?.stop();
    c.videoTrack = null;
    c.source = null;
    ui.Preview.srcObject = null;
    ui.Preview.hidden = true;
    ui.Vision.textContent = 'Зрение: выключено';
    status(reason + ' Ожидаем подтверждение API…', 'ЗАВЕРШЕНИЕ', 'busy');
    render();
    try {
      c.events.send(JSON.stringify({ type: 'session.close', event_id: eventId() }));
      c.closeTimer = setTimeout(() => cleanup(c, 'Соединение закрыто; итоговое использование API не подтверждено.', true), 15000);
    } catch {
      cleanup(c, 'Соединение закрыто; итоговое использование API не подтверждено.', true);
    }
  }

  function onEvent(c, raw) {
    if (!current(c)) return;
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    if (event.type === 'session.started') {
      if (c.ready || c.closing) return;
      c.ready = true;
      clearTimeout(c.startTimer);
      c.startedAt = performance.now();
      c.lastMeter = c.startedAt;
      status('Связь активна. Можно говорить и выбрать источник видео.', 'LIVE', 'active');
      ui.Vision.textContent = c.video?.currentDirection === 'sendonly' ? 'Зрение: выключено' : 'Зрение недоступно в этой сессии. Голос работает.';
      visionContext(c);
      updateContext(c, true);
      c.meter = setInterval(() => updateMeter(c), 500);
      c.contextTimer = setInterval(() => updateContext(c), 5000);
      render();
    } else if (event.type === 'session.resumed') {
      visionContext(c);
      updateContext(c, true);
    } else if (event.type === 'session.input_transcript.delta') caption(c, 'user', event);
    else if (event.type === 'session.output_transcript.delta') caption(c, 'ai', event);
    else if (event.type === 'session.closed') cleanup(c, 'Разговор завершён. API подтвердил закрытие.');
    else if (event.type === 'error') {
      const msg = 'API сообщил ошибку: ' + String(event.error?.code || 'live_error').slice(0,80);
      if (!c.ready) cleanup(c, msg, true); else status(msg, 'LIVE', 'active');
    }
  }

  function waitIce(peer, signal) {
    if (peer.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timer);
        peer.removeEventListener('icegatheringstatechange', changed);
        signal.removeEventListener('abort', cancelled);
        error ? reject(error) : resolve();
      };
      const changed = () => { if (peer.iceGatheringState === 'complete') finish(); };
      const cancelled = () => finish(new Error('Подключение отменено.'));
      const timer = setTimeout(() => finish(new Error('ICE: превышено время подключения.')), 10000);
      signal.addEventListener('abort', cancelled, { once: true });
      peer.addEventListener('icegatheringstatechange', changed);
      if (signal.aborted) cancelled(); else changed();
    });
  }

  async function startCall() {
    if (call || !available) return;
    const c = { abort: new AbortController(), captions: { user: [], ai: [] }, estimated: 0, muted: false,
      ready: false, closing: false, sharing: false, source: null };
    call = c;
    ui.UserText.textContent = ui.AiText.textContent = '—';
    ui.Time.textContent = '00:00';
    ui.Estimate.textContent = '≈ $0.00';
    status('Разрешите микрофон. Подключение расходует API-баланс.', 'СВЯЗЬ', 'busy');
    render();
    c.startTimer = setTimeout(() => cleanup(c, 'Не удалось установить WebRTC-соединение.', true), 45000);
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (!current(c)) return stopTracks(mic);
      c.mic = mic;
      c.peer = new RTCPeerConnection();
      const peer = c.peer;
      mic.getAudioTracks().forEach(track => peer.addTrack(track, mic));
      c.video = peer.addTransceiver('video', { direction: 'sendonly' });
      // GPT-Live negotiates H.264 where the browser offers it.
      const codecs = window.RTCRtpSender?.getCapabilities?.('video')?.codecs;
      if (codecs && c.video.setCodecPreferences) {
        const h264 = codecs.filter(codec => codec.mimeType.toLowerCase() === 'video/h264');
        if (h264.length) {
          try { c.video.setCodecPreferences([...h264, ...codecs.filter(codec => !h264.includes(codec))]); }
          catch { /* use browser defaults */ }
        }
      }
      c.events = peer.createDataChannel('oai-events');
      c.events.addEventListener('message', e => onEvent(c, e.data));
      c.events.addEventListener('close', () => cleanup(c, 'Связь потеряна; итоговое использование API не подтверждено.', true));
      peer.addEventListener('connectionstatechange', () => {
        if (['failed','closed'].includes(peer.connectionState)) cleanup(c,'WebRTC отключён; итоговое использование API не подтверждено.',true);
      });
      peer.addEventListener('track', e => {
        if (!current(c) || e.track.kind !== 'audio') return;
        ui.Audio.srcObject = new MediaStream([e.track]);
        ui.Audio.hidden = false;
        ui.Audio.play().catch(() => { if (current(c)) ui.Status.textContent = 'Нажмите ▶ на аудиоплеере, чтобы слышать AI.'; });
      });
      await peer.setLocalDescription(await peer.createOffer());
      await waitIce(peer, c.abort.signal);
      if (!current(c)) return;
      const r = await fetch(api('session'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sdp: peer.localDescription.sdp }), signal: c.abort.signal
      });
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.transport?.sdp || !body?.session?.id) throw new Error(body?.error || 'Live API не вернул SDP-ответ.');
      if (!current(c)) return;
      await peer.setRemoteDescription({ type: 'answer', sdp: body.transport.sdp });
      // /v1/live/sessions starts the session; wait for session.started.
    } catch (error) {
      if (current(c)) cleanup(c, error.name === 'NotAllowedError' ? 'Микрофон не разрешён.' : String(error.message || error).slice(0,200), true);
    }
  }

  async function share(c, source) {
    if (!current(c) || !c.ready || c.closing || c.sharing || c.video?.currentDirection !== 'sendonly') return;
    c.sharing = true;
    render();
    let stream;
    try {
      if (c.source === source) {
        updateMeter(c);
        c.videoTrack?.stop();
        c.videoTrack = null; c.source = null;
        ui.Preview.srcObject = null; ui.Preview.hidden = true;
        await c.video.sender.replaceTrack(null);
      } else {
        stream = source === 'screen'
          ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
          : await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!current(c) || c.closing) return stopTracks(stream);
        const track = stream.getVideoTracks()[0];
        if (!track) throw new Error('Нет видеодорожки');
        c.pendingVideo = track;
        try { await c.video.sender.replaceTrack(track); }
        finally { c.pendingVideo = null; }
        if (!current(c) || c.closing) return stopTracks(stream);
        updateMeter(c);
        c.videoTrack?.stop();
        c.videoTrack = track; c.source = source;
        ui.Preview.srcObject = new MediaStream([track]); ui.Preview.hidden = false;
        track.addEventListener('ended', () => {
          if (current(c) && c.videoTrack === track && !c.closing) {
            // A browser stop can arrive even while controls are temporarily disabled.
            updateMeter(c);
            c.videoTrack = null; c.source = null;
            ui.Preview.srcObject = null; ui.Preview.hidden = true;
            ui.Vision.textContent = 'Зрение: выключено';
            if (!c.pendingVideo && c.video.sender.track === track) void c.video.sender.replaceTrack(null).catch(() => {});
            visionContext(c);
            render();
          }
        });
        if (track.readyState === 'ended') {
          c.videoTrack = null; c.source = null;
          ui.Preview.srcObject = null; ui.Preview.hidden = true;
          await c.video.sender.replaceTrack(null);
        }
      }
      if (current(c) && !c.closing) {
        ui.Vision.textContent = c.source ? 'Зрение: ' + (c.source === 'screen' ? 'экран передаётся' : 'камера передаётся') : 'Зрение: выключено';
        visionContext(c);
      }
    } catch (error) {
      stopTracks(stream);
      if (current(c) && !c.closing) {
        if (!c.videoTrack) void c.video.sender.replaceTrack(null).catch(() => {});
        ui.Vision.textContent = 'Не удалось изменить видео. ' + (c.source ? 'Предыдущий источник активен.' : 'Голос работает.');
        visionContext(c);
      }
    } finally {
      if (current(c)) { c.sharing = false; render(); }
    }
  }

  ui.Start.addEventListener('click', () => void startCall());
  ui.Stop.addEventListener('click', () => { if (call) void closeCall(call); });
  ui.Mic.addEventListener('click', () => {
    const c = call;
    if (!c?.ready || c.closing) return;
    c.muted = !c.muted;
    c.mic.getAudioTracks().forEach(track => { track.enabled = !c.muted; });
    render();
  });
  ui.Screen.addEventListener('click', () => { if (call) void share(call, 'screen'); });
  ui.Camera.addEventListener('click', () => { if (call) void share(call, 'camera'); });
  ui.Context.addEventListener('change', () => {
    if (call?.ready) {
      if (ui.Context.checked) updateContext(call, true);
      else send(call, 'session.instructions.append', 'Автообновление контекста плеера выключено; прежние данные могут устареть. Не объявляй изменение.');
    }
    render();
  });
  ui.Sync.addEventListener('click', () => { if (call) updateContext(call, true); });
  panel.addEventListener('toggle', () => { if (panel.open && !call) void probe(); });
  // Closing the admin or collapsing the module ends any private conversation.
  const admin = byId('admin');
  new MutationObserver(() => { if (admin.hidden && call) void closeCall(call); }).observe(admin, { attributes: true, attributeFilter: ['hidden'] });
  panel.addEventListener('toggle', () => { if (!panel.open && call) void closeCall(call); });
  window.addEventListener('pagehide', () => { if (call) {
    if (call.ready && call.events?.readyState === 'open') {
      try { call.events.send(JSON.stringify({ type: 'session.close', event_id: eventId() })); } catch {}
    }
    cleanup(call, 'Страница закрыта.');
  } });
  if (panel.open && !checked) void probe();
  render();
})();
