// Интерактивный плеер стрима фокусов (тест), 34 сцены (наборы 1–3) + админ-панель.
// Бесшовный 0→0 плеер по мотивам MILO-STREEM public/app.js:
// одна очередь, два <video>-слота; запасной слот заранее грузит следующий клип и стоит на кадре 0;
// по 'ended' запасной стартует с кадра 0, а старый слот остаётся видимым (его последний кадр = якорь),
// пока новый не отрисует свой кадр 0. Слоты никогда не получают display:none — только opacity и z-index.
// Загрузка ленивая: при старте грузится только idle_01 (+ следующий клип в запасной слот), остальные — по мере надобности,
// браузер кэширует уже сыгранные клипы (HTTP-кэш).
(() => {
'use strict';
const $ = id => document.getElementById(id);
const src = name => 'video/' + name + '.mp4';

// ---- library: 34 scenes ----
const SCENES = [
  // Ожидание
  { clip: 'idle_01', cat: 'idle', set: 1, name: 'Спокойное ожидание' },
  { clip: 's3_01_idle_alive', cat: 'idle', set: 3, name: 'Живое ожидание: микродействия' },
  { clip: 's3_02_idle_bored', cat: 'idle', set: 3, name: 'Скучающий фокусник' },
  // Фокусы
  { clip: 'trick_ball_01', cat: 'trick', set: 1, name: 'Фокус с шаром' },
  { clip: 'trick_washer_01', cat: 'trick', set: 1, name: 'Фокус с шайбой' },
  { clip: 'trick_money_01', cat: 'trick', set: 1, name: 'Фокус с деньгами' },
  { clip: 'trick_fire_01', cat: 'trick', set: 1, name: 'Фокус с огнём' },
  { clip: 'combo_01', cat: 'trick', set: 1, name: 'Комбо: мега-фокус' },
  { clip: 's2_01_silk_vanish', cat: 'trick', set: 2, name: 'Красный платок' },
  { clip: 's2_02_red_rope', cat: 'trick', set: 2, name: 'Красная верёвка' },
  { clip: 's2_03_traffic_light_tube', cat: 'trick', set: 2, name: 'Светофор в трубке' },
  { clip: 's2_04_cups_and_balls', cat: 'trick', set: 2, name: 'Стаканчики и шарики' },
  { clip: 's2_05_floating_ball', cat: 'trick', set: 2, name: 'Левитация шарика' },
  // Приколы
  { clip: 's2_06_wrong_magic_fail', cat: 'fun', set: 2, name: 'Неправильный фокус (фейл)' },
  { clip: 's2_07_pompon_escape', cat: 'fun', set: 2, name: 'Помпон-непоседа' },
  { clip: 's2_08_change_bag', cat: 'fun', set: 2, name: 'Волшебный мешочек' },
  // Призывы
  { clip: 's2_09_hypno_tease_tap', cat: 'prompt', set: 2, name: 'Гипно-дразнилка: тапай' },
  { clip: 's3_03_prompt_likes_soft', cat: 'prompt', set: 3, name: 'А где же лайки? (мягко)' },
  { clip: 's3_04_prompt_likes_fanatic', cat: 'prompt', set: 3, name: 'Тапай с фанатизмом!' },
  { clip: 's3_05_prompt_subscribe', cat: 'prompt', set: 3, name: 'Намёк на подписку' },
  { clip: 's3_06_prompt_gift_cheeky', cat: 'prompt', set: 3, name: 'Хитрый намёк на подарок' },
  { clip: 's3_07_prompt_goal_close', cat: 'prompt', set: 3, name: 'Чуть-чуть до цели!' },
  { clip: 'tease_01', cat: 'prompt', set: 1, name: 'Дразнилка с шаром' },
  { clip: 'prompt_like_01', cat: 'prompt', set: 1, name: 'Просьба лайка' },
  { clip: 'prompt_sub_01', cat: 'prompt', set: 1, name: 'Просьба подписки' },
  { clip: 'prompt_gift_01', cat: 'prompt', set: 1, name: 'Просьба подарка' },
  // Реакции
  { clip: 's3_08_react_like_quick', cat: 'react', set: 3, name: 'Быстрая благодарность за лайк' },
  { clip: 's3_09_react_sub_clean', cat: 'react', set: 3, name: 'Новый подписчик' },
  { clip: 's3_10_react_big_donate_fanatic', cat: 'react', set: 3, name: 'Крупный донат с фанатизмом' },
  { clip: 's3_11_react_goal_reached', cat: 'react', set: 3, name: 'Финал: цель достигнута' },
  { clip: 's2_10_gift_shock_thanks', cat: 'react', set: 2, name: 'Шок и благодарность за подарок' },
  { clip: 'like_01', cat: 'react', set: 1, name: 'Благодарность за лайк' },
  { clip: 'subscribe_01', cat: 'react', set: 1, name: 'Благодарность за подписку' },
  { clip: 'donate_01', cat: 'react', set: 1, name: 'Реакция на донат' },
];
const CATS = [
  { id: 'all', label: 'Все' },
  { id: 'idle', label: 'Ожидание' },
  { id: 'trick', label: 'Фокусы' },
  { id: 'fun', label: 'Приколы' },
  { id: 'prompt', label: 'Призывы' },
  { id: 'react', label: 'Реакции' },
];
const byClip = new Map(SCENES.map(s => [s.clip, s]));
const sceneName = clip => { const s = byClip.get(clip); return s ? s.name + (s.set === 1 ? ' (набор 1)' : '') : clip; };

const IDLES = ['idle_01', 's3_01_idle_alive', 's3_02_idle_bored'];
const IDLE_STATUS = 'тапай по экрану ❤ дари подарки — запускай фокусы';
const makeIdle = clip => ({ clip, kind: 'idle', key: null, status: IDLE_STATUS });

const LEFT = [
  { key: 'like', ico: '❤️', label: 'лайк', clip: 's3_08_react_like_quick', toast: '❤️ Зритель: лайк!', status: '+1 лайк — спасибо!', goal: 20 },
  { key: 'sub', ico: '⭐', label: 'подписка', clip: 's3_09_react_sub_clean', toast: '⭐ Зритель подписался!', status: 'новый подписчик!', goal: 30 },
  { key: 'donate', ico: '💰', label: 'донат', clip: 's3_10_react_big_donate_fanatic', toast: '💰 Зритель: донат!', status: 'донат! спасибо!', goal: 120 },
  { key: 'combo', ico: '💥', label: 'комбо', clip: 'combo_01', toast: '💥 Зритель: комбо!', status: 'КОМБО! большой подарок', goal: 250 },
];
const RIGHT = [
  { key: 'ball', ico: '🔮', label: 'шар', clip: 'trick_ball_01', toast: '🎁 Зритель: шар!', status: 'фокус: ШАР', goal: 40 },
  { key: 'washer', ico: '⭕', label: 'шайба', clip: 'trick_washer_01', toast: '🎁 Зритель: шайба!', status: 'фокус: ШАЙБА', goal: 40 },
  { key: 'money', ico: '💵', label: 'деньги', clip: 'trick_money_01', toast: '🎁 Зритель: деньги!', status: 'фокус: ДЕНЬГИ', goal: 50 },
  { key: 'fire', ico: '🔥', label: 'огонь', clip: 'trick_fire_01', toast: '🎁 Зритель: огонь!', status: 'фокус: ОГОНЬ', goal: 50 },
];
// авто-призывы: только чистые немые сцены наборов 2–3
const PROMPTS = [
  { clip: 's2_09_hypno_tease_tap', key: 'ball', status: 'угадай, где шарик — тапай!' },
  { clip: 's3_03_prompt_likes_soft', key: 'like', status: 'а где же лайки? ❤️' },
  { clip: 's3_04_prompt_likes_fanatic', key: 'like', status: 'тапай по экрану — ставь лайки!' },
  { clip: 's3_05_prompt_subscribe', key: 'sub', status: 'подпишись, чтобы не пропустить фокусы' },
  { clip: 's3_06_prompt_gift_cheeky', key: 'donate', status: 'пришли подарок — и будет фокус' },
  { clip: 's3_07_prompt_goal_close', key: null, status: 'чуть-чуть до цели!' },
].map(p => Object.assign(p, { kind: 'prompt' }));
const GOAL_CLIP = 's3_11_react_goal_reached';
const GOAL_MAX = 1000;
const PROMPT_MIN_MS = 30000, PROMPT_MAX_MS = 45000;
const QUEUE_MAX = 30;
const qp = new URLSearchParams(location.search);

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

// ---- goal ----
let goal = 0, goalShown = 0, goalCelebrated = false;
function addGoal(v) {
  const before = goal;
  goal = Math.max(0, Math.min(GOAL_MAX, goal + v));
  if (goal >= GOAL_MAX && before < GOAL_MAX && !goalCelebrated) {
    goalCelebrated = true;
    enqueue({ clip: GOAL_CLIP, kind: 'admin', key: null, status: '🎉 ЦЕЛЬ ДОСТИГНУТА! Мега-фокус!' });
    toast('🎉 Цель 100% — мега-фокус!');
    mark('goal-reached');
  }
  if (goal < GOAL_MAX) goalCelebrated = false;
}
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
  applyMusicOutput();
}
function start(withSound) {
  if (started) return;
  started = true; soundOn = withSound;
  $('gate').classList.add('hidden');
  lastTick = performance.now();
  advanceScene('start');
  applySound();
  if (withSound) musicAutoStart();
}
$('gateSound').addEventListener('click', () => start(true));
$('gateMute').addEventListener('click', () => start(false));
soundToggle.addEventListener('click', () => { soundOn = !soundOn; applySound(); if (soundOn && started && !music.startedOnce && !music.userPaused) musicAutoStart(); if (scene.active && scene.active.paused && !scene.active.ended) scene.active.play().catch(() => {}); });

// ---- seamless 0→0 player ----
const slots = [$('slotA'), $('slotB')];
const slotClip = new Map();   // slot -> clip name loaded
const scene = { queue: [], current: null, active: null, swapping: false, safetyTimer: null, seq: 0 };
const otherSlot = el => (slots[0] === el ? slots[1] : slots[0]);
const log = [];
function mark(ev, extra) { log.push(Object.assign({ t: Math.round(performance.now()), ev }, extra || {})); if (log.length > 400) log.shift(); }

function loadSlot(el, clip) {
  slotClip.set(el, clip);
  const href = src(clip);
  if (el.dataset.href !== href) { el.dataset.href = href; el.src = href; el.load(); }
  try { if (el.currentTime !== 0) el.currentTime = 0; } catch (e) { /* not seekable yet */ }
}

// idle rotation: idle_01 → s3_01 → s3_02 → idle_01 …  (the idle that comes next when the queue is empty)
let idlePtr = 0;            // index of the NEXT idle in IDLES
let plannedIdle = null;     // fixed choice for the upcoming gap (keeps standby prediction stable)
function peekIdleClip() { if (!plannedIdle) plannedIdle = IDLES[idlePtr]; return plannedIdle; }
function takeIdle() {
  const clip = peekIdleClip();
  plannedIdle = null;
  idlePtr = (IDLES.indexOf(clip) + 1) % IDLES.length;
  return makeIdle(clip);
}
// avoid showing the same idle twice in a row when the admin queued an idle scene
function skipIdleIfSame(clip) { if (IDLES.includes(clip) && !plannedIdle && IDLES[idlePtr] === clip) idlePtr = (idlePtr + 1) % IDLES.length; }

function nextClip() { return scene.queue[0] ? scene.queue[0].clip : peekIdleClip(); }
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
  if (next && next.kind === 'idle' && IDLES.includes(next.clip) && finished && finished.kind === 'idle') { /* admin idle queued */ }
  if (!next) next = takeIdle();
  else { skipIdleIfSame(next.clip); if (IDLES.includes(next.clip)) plannedIdle = null; }
  // first scene ever: start with idle_01
  if (!scene.active && !finished && next.kind === 'idle') { next = makeIdle('idle_01'); plannedIdle = null; idlePtr = 1; }
  // pick the slot that holds the next clip parked on frame 0, else the free one
  let target;
  if (!scene.active) target = slots[0];
  else target = otherSlot(scene.active);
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
  renderAdminQueue();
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
function clearQueue() { scene.queue.length = 0; prepareStandby(); updateQueue(); }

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
  setStatus(item.status || IDLE_STATUS);
  if (item.kind === 'gift') addGoal(item.goal || 0);
  renderAdminNow();
}
function onItemEnd(item) { /* clips always play to their end */ }

// ---- engagement prompts: after 30–45 s of idle, queue one prompt (rotating) ----
let idleMs = 0, promptIdx = 0, lastTick = performance.now(), autoPrompts = true;
let promptFixedMs = 0;
let nextPromptMs = PROMPT_MIN_MS + Math.random() * (PROMPT_MAX_MS - PROMPT_MIN_MS);
if (qp.get('prompt')) { const v = Number(qp.get('prompt')) * 1000; if (v > 0) { promptFixedMs = v; nextPromptMs = v; } } // for testing
if (qp.get('autoprompt') === '0') autoPrompts = false;
setInterval(() => {
  const now = performance.now(); const dt = now - lastTick; lastTick = now;
  if (!started || document.hidden || !autoPrompts) return;
  if (scene.current && scene.current.kind === 'idle' && scene.queue.length === 0) {
    idleMs += dt;
    if (idleMs >= nextPromptMs) {
      idleMs = 0; nextPromptMs = promptFixedMs || (PROMPT_MIN_MS + Math.random() * (PROMPT_MAX_MS - PROMPT_MIN_MS));
      const p = PROMPTS[promptIdx++ % PROMPTS.length];
      enqueue(Object.assign({}, p));
      mark('prompt-queued', { clip: p.clip });
    }
  }
}, 250);

// ---- watchdog: restart a paused active slot ----
setInterval(() => {
  const el = scene.active;
  if (started && el && scene.current && !scene.swapping && el.paused && !el.ended) { mark('watchdog-play'); el.play().catch(() => {}); }
}, 1000);

// ================= АДМИН-ПАНЕЛЬ =================
const admin = $('admin'), adminOpen = $('adminOpen');
let adminCat = 'all', cleanScreen = false;
const tabsEl = $('admTabs'), listEl = $('admList');

function buildTabs() {
  for (const c of CATS) {
    const n = c.id === 'all' ? SCENES.length : SCENES.filter(s => s.cat === c.id).length;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'adm-tab'; b.dataset.cat = c.id;
    b.textContent = c.label + ' (' + n + ')';
    b.addEventListener('click', () => { adminCat = c.id; renderList(); });
    tabsEl.appendChild(b);
  }
}
function renderList() {
  for (const b of tabsEl.children) b.classList.toggle('on', b.dataset.cat === adminCat);
  listEl.innerHTML = '';
  const cats = adminCat === 'all' ? CATS.filter(c => c.id !== 'all') : CATS.filter(c => c.id === adminCat);
  for (const c of cats) {
    const items = SCENES.filter(s => s.cat === c.id);
    const h = document.createElement('div'); h.className = 'adm-group'; h.textContent = c.label + ' (' + items.length + ')';
    listEl.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'adm-grid';
    for (const s of items) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'adm-scene'; b.dataset.clip = s.clip;
      const label = s.name + (s.set === 1 ? ' (набор 1)' : '');
      b.innerHTML = '<span class="adm-name"></span><span class="adm-badge s' + s.set + '">набор ' + s.set + '</span>';
      b.querySelector('.adm-name').textContent = label;
      b.addEventListener('click', () => adminQueueScene(s, b));
      grid.appendChild(b);
    }
    listEl.appendChild(grid);
  }
}
function adminQueueScene(s, btn) {
  const kind = s.cat === 'idle' ? 'idle' : (s.cat === 'prompt' ? 'prompt' : 'admin');
  const ok = enqueue({ clip: s.clip, kind, key: null, status: '🎬 ' + sceneName(s.clip), admin: true });
  if (btn) { btn.classList.add('queued'); setTimeout(() => btn.classList.remove('queued'), 350); }
  if (!ok) { const q = $('admQueueN'); q.textContent = 'полна'; }
}
function renderAdminQueue() {
  const ol = $('admQueue'); if (!ol) return;
  $('admQueueN').textContent = scene.queue.length;
  ol.innerHTML = '';
  if (!scene.queue.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'очередь пуста — идёт ожидание'; ol.appendChild(li); return; }
  scene.queue.forEach((it, i) => {
    const li = document.createElement('li');
    li.textContent = (i + 1) + '. ' + sceneName(it.clip);
    ol.appendChild(li);
  });
}
function renderAdminNow() {
  const el = $('adminNow'); if (!el) return;
  el.textContent = 'Сейчас: ' + (scene.current ? sceneName(scene.current.clip) : '—') + '  ·  цель ' + goal + ' / ' + GOAL_MAX;
}
setInterval(() => { if (!admin.hidden) renderAdminNow(); }, 500);

function setAdmin(open) {
  admin.hidden = !open;
  adminOpen.classList.toggle('open', open);
  document.body.classList.toggle('admin-open', open);
}
adminOpen.addEventListener('click', () => setAdmin(admin.hidden));
$('adminClose').addEventListener('click', () => setAdmin(false));

function renderTools() {
  $('admAuto').innerHTML = 'Авто-призывы: <b>' + (autoPrompts ? 'ВКЛ' : 'ВЫКЛ') + '</b>';
  $('admAuto').classList.toggle('on', autoPrompts);
  $('admClean').innerHTML = 'Чистый экран: <b>' + (cleanScreen ? 'ВКЛ' : 'ВЫКЛ') + '</b>';
  $('admClean').classList.toggle('on', cleanScreen);
}
$('admAuto').addEventListener('click', () => { autoPrompts = !autoPrompts; idleMs = 0; renderTools(); });
$('admClean').addEventListener('click', () => { cleanScreen = !cleanScreen; document.body.classList.toggle('clean', cleanScreen); renderTools(); });
$('admGoalAdd').addEventListener('click', () => { addGoal(100); renderAdminNow(); });
$('admGoalReset').addEventListener('click', () => { goal = 0; goalCelebrated = false; renderAdminNow(); });
$('admClear').addEventListener('click', clearQueue);

buildTabs(); renderList(); renderTools(); renderAdminQueue();
if (qp.get('admin') === '1') setAdmin(true);
if (qp.get('clean') === '1') { cleanScreen = true; document.body.classList.add('clean'); renderTools(); }

// ================= ФОНОВАЯ МУЗЫКА (админка) =================
// Отдельный <audio>, играет тихо под живым звуком сцен. Громкость по умолчанию 20%.
// Плейлист крутится по кругу. Общий выключатель звука (🔇 / «Смотреть без звука») глушит и музыку.
const MUSIC = [
  { file: "01_sneaky_snitch.mp3", title: "Sneaky Snitch", mood: "Игривая магия / слэпстик", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 136.65 },
  { file: "02_monkeys_spinning_monkeys.mp3", title: "Monkeys Spinning Monkeys", mood: "Весёлое пиццикато / комедия", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 125.1 },
  { file: "03_c_funk.mp3", title: "C-Funk", mood: "Уличный фанк / грув", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 170.34 },
  { file: "04_backbay_lounge.mp3", title: "Backbay Lounge", mood: "Лёгкий джаз / лаунж", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 266.58 },
  { file: "05_deadly_roulette.mp3", title: "Deadly Roulette", mood: "Загадочный фокус / джаз-нуар", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 159.32 },
  { file: "06_happy_happy_game_show.mp3", title: "Happy Happy Game Show", mood: "Весёлый темп / драйв", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 158.69 },
  { file: "07_airport_lounge.mp3", title: "Airport Lounge", mood: "Спокойный фон / лёгкий лаунж", artist: "Kevin MacLeod", source: "incompetech.com", license: "CC BY 4.0", dur: 307.7 },
  { file: "08_going_bananas.mp3", title: "Going Bananas", mood: "Заводная комедия / драйв", artist: "Bryan Teoh", source: "FreePD.com (архив archive.org/details/freepd)", license: "CC0 / Public Domain", dur: 140.62 },
];
const bgm = new Audio();
bgm.preload = 'none';
bgm.loop = false;
const music = { idx: 0, volume: 0.35, playing: false, wantPlay: false, userPaused: false, startedOnce: false, loaded: -1 };
function musicAudible() { return soundOn; }
function applyMusicOutput() {
  bgm.volume = music.volume;
  bgm.muted = !musicAudible();
  if (!musicAudible()) { if (!bgm.paused) bgm.pause(); }
  else if (music.wantPlay && bgm.paused) bgm.play().catch(() => {});
  renderMusic();
}
function musicLoad(i, autoplay, fromUser) {
  music.idx = (i + MUSIC.length) % MUSIC.length;
  const t = MUSIC[music.idx];
  if (music.loaded !== music.idx) { bgm.src = 'audio/' + t.file; music.loaded = music.idx; }
  if (autoplay) musicPlay(!!fromUser);
  else renderMusic();
}
function musicPlay(fromUser) {
  if (fromUser && !soundOn) {
    soundOn = true;
    for (const el of slots) el.muted = !(soundOn && el === scene.active);
    soundToggle.textContent = '🔊';
  }
  music.wantPlay = true; music.userPaused = false;
  if (music.loaded !== music.idx) { bgm.src = 'audio/' + MUSIC[music.idx].file; music.loaded = music.idx; }
  bgm.volume = music.volume;
  bgm.muted = !musicAudible();
  if (musicAudible()) bgm.play().catch(err => { mark('music-play-failed', { err: err && err.name }); });
  renderMusic();
}
function musicPause() {
  music.wantPlay = false; music.userPaused = true;
  bgm.pause();
  renderMusic();
}
function musicAutoStart() {
  if (music.userPaused) { applyMusicOutput(); return; }
  music.startedOnce = true;
  musicPlay();
}
bgm.addEventListener('ended', () => { musicLoad(music.idx + 1, true); mark('music-next', { idx: music.idx }); });
bgm.addEventListener('play', () => { music.playing = true; renderMusic(); });
bgm.addEventListener('pause', () => { music.playing = false; renderMusic(); });
bgm.addEventListener('error', () => { mark('music-error', { idx: music.idx }); if (music.wantPlay) setTimeout(() => musicLoad(music.idx + 1, true), 800); });

function fmtDur(sec) { const m = Math.floor(sec / 60), s = Math.round(sec % 60); return m + ':' + String(s).padStart(2, '0'); }
function buildMusicList() {
  const ol = $('musList'); ol.innerHTML = '';
  MUSIC.forEach((t, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'mus-track'; b.dataset.idx = i;
    b.innerHTML = '<span class="mus-ico">♪</span><span class="mus-txt"><span class="mus-mood"></span> <span class="mus-name"></span></span><span class="mus-dur"></span>';
    b.querySelector('.mus-mood').textContent = t.mood;
    b.querySelector('.mus-name').textContent = '— ' + t.title;
    b.querySelector('.mus-dur').textContent = fmtDur(t.dur);
    b.title = t.title + ' — ' + t.artist + ' (' + t.license + ')';
    b.addEventListener('click', () => { if (music.idx === i && music.wantPlay && !bgm.paused && soundOn) return; musicLoad(i, true, true); });
    li.appendChild(b); ol.appendChild(li);
  });
  const creds = [...new Set(MUSIC.map(t => t.artist + ' — ' + t.license + ' (' + t.source + ')'))];
  $('musCredits').textContent = 'Лицензии: Kevin MacLeod (incompetech.com) — CC BY 4.0, нужна атрибуция; Going Bananas — Bryan Teoh, FreePD, CC0.';
}
function renderMusic() {
  const list = $('musList'); if (!list) return;
  const t = MUSIC[music.idx];
  const active = music.wantPlay && musicAudible() && !bgm.paused;
  const playBtn = $('musPlay');
  playBtn.textContent = music.wantPlay && !bgm.paused ? '⏸ Пауза' : '▶ Вкл';
  playBtn.classList.toggle('on', music.wantPlay && !bgm.paused);
  let st;
  if (!started) st = 'включится после старта';
  else if (!soundOn) st = 'звук выключен 🔇';
  else if (active) st = '▶ ' + t.mood + ' — ' + t.title;
  else if (music.wantPlay) st = '⏸ ' + t.title;
  else st = 'пауза · ' + t.title;
  $('musNow').textContent = st;
  [...list.querySelectorAll('.mus-track')].forEach((b, i) => {
    const on = i === music.idx && music.wantPlay;
    b.classList.toggle('playing', on);
    b.querySelector('.mus-ico').textContent = on ? (bgm.paused ? '❚❚' : '▶') : '♪';
  });
  if (music.shownIdx !== music.idx) {
    music.shownIdx = music.idx;
    const row = list.querySelector('.mus-track[data-idx="' + music.idx + '"]');
    if (row && !$('admin').hidden) { const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop; if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = Math.max(0, top - 4); }
  }
  $('musVolN').textContent = Math.round(music.volume * 100) + '%';
}
$('musPlay').addEventListener('click', () => { if (music.wantPlay && !bgm.paused && soundOn) musicPause(); else musicPlay(true); });
$('musNext').addEventListener('click', () => musicLoad(music.idx + 1, true, true));
$('musVol').addEventListener('input', e => { music.volume = Math.max(0, Math.min(1, Number(e.target.value) / 100)); bgm.volume = music.volume; renderMusic(); });
$('musFold').addEventListener('click', () => $('admMusic').classList.toggle('folded'));
bgm.volume = music.volume; bgm.muted = true;
buildMusicList(); renderMusic();
const isObs = qp.get('obs') === '1' || typeof window.obsstudio !== 'undefined' || /OBS\//i.test(navigator.userAgent);
if (isObs) {
  document.body.classList.add('obs');
  $('gate').classList.add('hidden');
  start(true);
}

// ---- debug/testing hook ----
window.__player = {
  log, scene, slots, slotClip, SCENES,
  state: () => ({ current: scene.current && scene.current.clip, queue: scene.queue.map(i => i.clip), active: scene.active && scene.active.id, goal, autoPrompts, cleanScreen,
    nextIdle: peekIdleClip(),
    slots: slots.map(s => ({ id: s.id, clip: slotClip.get(s), ct: +s.currentTime.toFixed(3), opacity: s.style.opacity, z: s.style.zIndex, paused: s.paused, ended: s.ended, ready: s.readyState })) }),
  click: key => { const it = LEFT.concat(RIGHT).find(i => i.key === key); if (it) onGift(it); },
  music: () => ({ idx: music.idx, file: MUSIC[music.idx].file, title: MUSIC[music.idx].title, volume: bgm.volume, muted: bgm.muted, paused: bgm.paused, ct: +bgm.currentTime.toFixed(2), wantPlay: music.wantPlay, userPaused: music.userPaused, soundOn, src: bgm.currentSrc, tracks: MUSIC.length }),
};
})();
