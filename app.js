// Интерактивный плеер стрима фокусов (тест). Бесшовный 0→0 плеер по мотивам MILO-STREEM public/app.js:
// одна очередь, два <video>-слота; запасной слот заранее грузит следующий клип и стоит на кадре 0;
// по 'ended' запасной стартует с кадра 0, а старый слот остаётся видимым (его последний кадр = якорь),
// пока новый не отрисует свой кадр 0. Слоты никогда не получают display:none — только opacity и z-index.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const CLIPS = ['idle_01','tease_01','prompt_like_01','prompt_sub_01','prompt_gift_01','like_01','subscribe_01','donate_01','trick_ball_01','trick_washer_01','trick_money_01','trick_fire_01','combo_01'];
const src = name => 'video/' + name + '.mp4';
const IDLE = { clip: 'idle_01', kind: 'idle', key: null, status: 'тапай по экрану ❤ дари подарки — запускай фокусы' };

const LEFT = [
  { key: 'like', ico: '❤️', label: 'лайк', clip: 'like_01', toast: '❤️ Зритель: лайк!', status: '+1 лайк — спасибо!', goal: 20 },
  { key: 'sub', ico: '⭐', label: 'подписка', clip: 'subscribe_01', toast: '⭐ Зритель подписался!', status: 'новый подписчик!', goal: 30 },
  { key: 'donate', ico: '💰', label: 'донат', clip: 'donate_01', toast: '💰 Зритель: донат!', status: 'донат! спасибо!', goal: 120 },
  { key: 'combo', ico: '💥', label: 'комбо', clip: 'combo_01', toast: '💥 Зритель: комбо!', status: 'КОМБО! большой подарок', goal: 250 },
];
const RIGHT = [
  { key: 'ball', ico: '🔮', label: 'шар', clip: 'trick_ball_01', toast: '🎁 Зритель: шар!', status: 'фокус: ШАР', goal: 40 },
  { key: 'washer', ico: '⭕', label: 'шайба', clip: 'trick_washer_01', toast: '🎁 Зритель: шайба!', status: 'фокус: ШАЙБА', goal: 40 },
  { key: 'money', ico: '💵', label: 'деньги', clip: 'trick_money_01', toast: '🎁 Зритель: деньги!', status: 'фокус: ДЕНЬГИ', goal: 50 },
  { key: 'fire', ico: '🔥', label: 'огонь', clip: 'trick_fire_01', toast: '🎁 Зритель: огонь!', status: 'фокус: ОГОНЬ', goal: 50 },
];
const PROMPTS = [
  { clip: 'tease_01', kind: 'prompt', key: 'ball', status: 'хочешь фокус? жми подарок справа' },
  { clip: 'prompt_like_01', kind: 'prompt', key: 'like', status: 'поставь лайк — он ответит' },
  { clip: 'prompt_sub_01', kind: 'prompt', key: 'sub', status: 'подпишись, чтобы не пропустить фокусы' },
  { clip: 'prompt_gift_01', kind: 'prompt', key: 'donate', status: 'пришли подарок — и будет фокус' },
];
const GOAL_MAX = 1000;
const PROMPT_MIN_MS = 30000, PROMPT_MAX_MS = 45000;
const QUEUE_MAX = 30;

// ---- stage scaling: logical 1080x1920 fitted into the viewport ----
const stage = $('stage');
function fit() {
  const s = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
  stage.style.transform = 'scale(' + s + ')';
}
window.addEventListener('resize', fit); window.addEventListener('orientationchange', fit); fit();

// ---- menus ----
const buttons = new Map(); const counts = new Map();
function buildMenu(el, items) {
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn' + (it.label.length >= 7 ? ' long' : ''); b.dataset.key = it.key;
    b.innerHTML = '<span class="ico">' + it.ico + '</span><span class="lab">' + it.label + '</span><span class="cnt"></span>';
    b.addEventListener('click', () => onGift(it));
    el.appendChild(b); buttons.set(it.key, b); counts.set(it.key, 0);
  }
}
buildMenu($('menuLeft'), LEFT); buildMenu($('menuRight'), RIGHT);

const statusEl = $('status'), queueEl = $('queue'), queueN = $('queueN'), toastsEl = $('toasts');
function setStatus(t) { statusEl.textContent = t; statusEl.classList.toggle('small', t.length >= 26); }
function setActiveKey(k) { for (const [key, b] of buttons) b.classList.toggle('on', key === k); }
function toast(text) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = text;
  toastsEl.appendChild(t); while (toastsEl.children.length > 3) toastsEl.firstChild.remove();
  setTimeout(() => t.remove(), 3100);
}
let goal = 0, goalShown = 0;
function addGoal(v) { goal = Math.min(GOAL_MAX, goal + v); }
function renderGoal() {
  if (goalShown === goal) return;
  goalShown += Math.sign(goal - goalShown) * Math.max(1, Math.abs(goal - goalShown) / 8);
  if (Math.abs(goal - goalShown) < 1) goalShown = goal;
  const g = Math.round(goalShown);
  $('goalFill').style.width = (g / GOAL_MAX * 100) + '%';
  $('goalText').textContent = g + ' / ' + GOAL_MAX + ' ❤';
}
setInterval(renderGoal, 40);

// ---- sound ----
let soundOn = false, started = false;
const soundToggle = $('soundToggle');
function applySound() {
  for (const el of slots) el.muted = !(soundOn && el === scene.active);
  soundToggle.textContent = soundOn ? '🔊' : '🔇';
}
function start(withSound) {
  if (started) return;
  started = true; soundOn = withSound;
  $('gate').classList.add('hidden');
  lastTick = performance.now();
  advanceScene('start');
  applySound();
}
$('gateSound').addEventListener('click', () => start(true));
$('gateMute').addEventListener('click', () => start(false));
soundToggle.addEventListener('click', () => { soundOn = !soundOn; applySound(); if (scene.active && scene.active.paused && !scene.active.ended) scene.active.play().catch(() => {}); });

// ---- seamless 0→0 player ----
const slots = [$('slotA'), $('slotB')];
const slotClip = new Map();   // slot -> clip name loaded
const blobs = new Map();      // clip -> blob: URL (fully downloaded, so swaps never wait on the network)
const scene = { queue: [], current: null, active: null, swapping: false, safetyTimer: null, seq: 0 };
const otherSlot = el => (slots[0] === el ? slots[1] : slots[0]);
const log = [];
function mark(ev, extra) { log.push(Object.assign({ t: Math.round(performance.now()), ev }, extra || {})); if (log.length > 400) log.shift(); }

function loadSlot(el, clip) {
  slotClip.set(el, clip);
  const href = blobs.get(clip) || src(clip);
  if (el.dataset.href !== href) { el.dataset.href = href; el.src = href; el.load(); }
  try { if (el.currentTime !== 0) el.currentTime = 0; } catch (e) { /* not seekable yet */ }
}
function nextClip() { return scene.queue[0] ? scene.queue[0].clip : IDLE.clip; }
function prepareStandby() {
  if (!scene.active || scene.swapping) return;
  const standby = otherSlot(scene.active);
  const next = nextClip();
  if (slotClip.get(standby) === next) {
    // already loaded there; make sure it is parked on frame 0 (it may be a clip that played earlier)
    if (standby.readyState >= 1) { try { if (standby.currentTime !== 0) standby.currentTime = 0; } catch (e) {} }
    return;
  }
  loadSlot(standby, next);
}

function startItem(el, item) {
  const prev = scene.active;
  clearTimeout(scene.safetyTimer);
  if (slotClip.get(el) !== item.clip) loadSlot(el, item.clip);
  else { try { if (el.currentTime !== 0) el.currentTime = 0; } catch (e) {} }
  scene.active = el; scene.current = item;
  scene.swapping = Boolean(prev && prev !== el);
  el.style.zIndex = 3;               // new slot on top, still transparent until it paints
  el.muted = !soundOn;
  if (prev && prev !== el) prev.muted = true; // it is at its end anyway
  onItemStart(item);
  mark('start', { clip: item.clip, slot: el.id, prev: prev ? prev.id : null });
  let revealed = false;
  const reveal = why => {
    if (revealed || scene.active !== el) return;
    revealed = true;
    el.style.opacity = 1;
    if (prev && prev !== el) { prev.pause(); prev.style.opacity = 0; prev.style.zIndex = 1; prev.muted = true; }
    scene.swapping = false;
    mark('reveal', { clip: item.clip, why, ct: +el.currentTime.toFixed(3) });
    prepareStandby();
  };
  const p = el.play();
  (p || Promise.resolve()).then(() => {
    if (typeof el.requestVideoFrameCallback === 'function') {
      // rVFC fires right before the frame is composited; wait one more animation frame so it is really on screen.
      el.requestVideoFrameCallback(() => requestAnimationFrame(() => reveal('rvfc')));
      setTimeout(() => reveal('rvfc-timeout'), 300);
    } else {
      const check = () => { if (el.currentTime > 0 || el.ended) requestAnimationFrame(() => reveal('time')); else if (!revealed) requestAnimationFrame(check); };
      requestAnimationFrame(check);
      setTimeout(() => reveal('fallback'), 250);
    }
  }).catch(err => {
    console.warn('play failed', err && err.name);
    if (err && err.name === 'NotAllowedError' && !el.muted) { el.muted = true; soundOn = false; applySound(); el.play().then(() => reveal('muted-retry')).catch(() => reveal('error')); }
    else reveal('error');
  });
  const dur = (el.duration && isFinite(el.duration)) ? el.duration * 1000 : 11000;
  scene.safetyTimer = setTimeout(() => { if (scene.active === el && scene.current === item) { mark('safety', { clip: item.clip }); advanceScene('timeout'); } }, dur + 8000);
}

function advanceScene(reason) {
  const finished = scene.current;
  scene.current = null;
  if (finished) onItemEnd(finished, reason);
  let next = scene.queue.shift();
  if (!next) next = Object.assign({}, IDLE);
  // pick the slot that holds the next clip parked on frame 0, else the free one
  let target;
  if (!scene.active) target = slots[0];
  else {
    const standby = otherSlot(scene.active);
    target = standby;
  }
  startItem(target, next);
  updateQueue();
}

for (const el of slots) {
  el.style.opacity = 0; el.style.zIndex = 1;
  el.addEventListener('ended', () => { if (el === scene.active && !scene.swapping) { mark('ended', { clip: scene.current && scene.current.clip }); advanceScene('ended'); } });
  el.addEventListener('error', () => { if (el === scene.active) { mark('error', { clip: slotClip.get(el) }); setTimeout(() => advanceScene('error'), 300); } });
}

function updateQueue() {
  const n = scene.queue.filter(i => i.kind === 'gift').length;
  queueEl.hidden = n === 0; queueN.textContent = n;
}
function enqueue(item) {
  if (scene.queue.length >= QUEUE_MAX) return false;
  item.id = ++scene.seq;
  scene.queue.push(item);
  if (!scene.current) { if (started) advanceScene('queued'); }
  else prepareStandby();
  updateQueue();
  return true;
}

function onGift(it) {
  if (!started) return;
  const ok = enqueue({ clip: it.clip, kind: 'gift', key: it.key, status: it.status, toast: it.toast, goal: it.goal });
  if (ok) {
    counts.set(it.key, counts.get(it.key) + 1);
    const c = buttons.get(it.key).querySelector('.cnt'); c.textContent = counts.get(it.key); c.classList.add('show');
    toast(it.toast);
  } else toast('Очередь полна, подождите…');
}
// tap on the scene = like
$('scene').addEventListener('click', () => onGift(LEFT[0]));

function onItemStart(item) {
  setActiveKey(item.key);
  setStatus(item.status || IDLE.status);
  if (item.kind === 'gift') addGoal(item.goal || 0);
}
function onItemEnd(item) { /* clips always play to their end */ }

// ---- engagement prompts: after 30–45 s of idle, queue one prompt (rotating) ----
let idleMs = 0, promptIdx = 0, lastTick = performance.now();
let nextPromptMs = PROMPT_MIN_MS + Math.random() * (PROMPT_MAX_MS - PROMPT_MIN_MS);
const qp = new URLSearchParams(location.search);
if (qp.get('prompt')) { const v = Number(qp.get('prompt')) * 1000; if (v > 0) nextPromptMs = v; } // for testing
setInterval(() => {
  const now = performance.now(); const dt = now - lastTick; lastTick = now;
  if (!started || document.hidden) return;
  if (scene.current && scene.current.kind === 'idle' && scene.queue.length === 0) {
    idleMs += dt;
    if (idleMs >= nextPromptMs) {
      idleMs = 0; nextPromptMs = PROMPT_MIN_MS + Math.random() * (PROMPT_MAX_MS - PROMPT_MIN_MS);
      enqueue(Object.assign({}, PROMPTS[promptIdx++ % PROMPTS.length]));
      mark('prompt-queued', { clip: scene.queue[scene.queue.length - 1] && scene.queue[scene.queue.length - 1].clip });
    }
  }
}, 250);

// ---- watchdog: restart a paused active slot ----
setInterval(() => {
  const el = scene.active;
  if (started && el && scene.current && !scene.swapping && el.paused && !el.ended) { mark('watchdog-play'); el.play().catch(() => {}); }
}, 1000);

// ---- preload everything into memory (blob URLs) so a swap never waits for the network ----
async function preloadAll() {
  await Promise.all(CLIPS.map(async c => {
    try { const r = await fetch(src(c)); if (r.ok) blobs.set(c, URL.createObjectURL(await r.blob())); } catch (e) {}
  }));
  mark('preloaded', { n: blobs.size });
}
preloadAll();

// ---- debug/testing hook ----
window.__player = {
  log, scene, slots, slotClip, blobs,
  state: () => ({ current: scene.current && scene.current.clip, queue: scene.queue.map(i => i.clip), active: scene.active && scene.active.id, goal,
    slots: slots.map(s => ({ id: s.id, clip: slotClip.get(s), ct: +s.currentTime.toFixed(3), opacity: s.style.opacity, z: s.style.zIndex, paused: s.paused, ended: s.ended })) }),
  click: key => { const it = LEFT.concat(RIGHT).find(i => i.key === key); if (it) onGift(it); },
};
})();
