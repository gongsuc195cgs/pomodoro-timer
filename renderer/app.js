// ===== 常量 =====
const CIRC = 2 * Math.PI * 88; // 环形周长 (r=88)
const PHASES = {
  focus: { label: '专注' },
  short: { label: '短休息' },
  long: { label: '长休息' },
};
const PHASE_COLOR = { focus: 'var(--accent)', short: 'var(--short)', long: 'var(--long)' };
const SETTING_KEY = { focus: 'focus', short: 'shortBreak', long: 'longBreak' };

// ===== DOM 引用 =====
const timeEl = document.getElementById('time');
const phaseLabelEl = document.getElementById('phase-label');
const ringEl = document.getElementById('ring');
const dotsEl = document.getElementById('dots');
const startBtn = document.getElementById('btn-start');
const resetBtn = document.getElementById('btn-reset');
const skipBtn = document.getElementById('btn-skip');
const todayCountEl = document.getElementById('today-count');
const chartEl = document.getElementById('chart');
const statsListEl = document.getElementById('stats-list');
const panelSettings = document.getElementById('panel-settings');
const panelStats = document.getElementById('panel-stats');

const inFocus = document.getElementById('in-focus');
const inShort = document.getElementById('in-short');
const inLong = document.getElementById('in-long');
const inInterval = document.getElementById('in-interval');
const inAutostart = document.getElementById('in-autostart');
const inSound = document.getElementById('in-sound');
const inTop = document.getElementById('in-top');

// ===== 状态 =====
let settings = null;
let stats = null;
let todayCount = 0;
let phase = 'focus';
let cycleCount = 0;   // 当前周期内已完成的专注数
let running = false;
let remainingMs = 0;
let endAt = null;
let timerId = null;

// ===== 工具 =====
function durationMs(p) {
  return settings[SETTING_KEY[p]] * 60000;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function numOf(el, min, max, fallback) {
  const v = parseInt(el.value, 10);
  return Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

// ===== 计时核心 =====
function start() {
  if (running) return;
  running = true;
  if (remainingMs <= 0) remainingMs = durationMs(phase);
  endAt = Date.now() + remainingMs;
  timerId = setInterval(tick, 200);
  updateStartBtn();
}

function pause() {
  if (!running) return;
  running = false;
  clearInterval(timerId);
  timerId = null;
  remainingMs = Math.max(0, endAt - Date.now());
  updateStartBtn();
}

function tick() {
  const remain = endAt - Date.now();
  remainingMs = Math.max(0, remain);
  render();
  if (remain <= 0) completePhase();
}

function reset() {
  pause();
  remainingMs = durationMs(phase);
  render();
}

function skip() {
  pause();
  moveToNextPhase(false);
}

// 阶段自然结束 → 计数 + 提醒 + 进入下一阶段
async function completePhase() {
  if (phase === 'focus') {
    const res = await window.api.recordPomodoro();
    stats = res.stats;
    todayCount = res.todayCount;
    updateToday();
    cycleCount += 1;
  }
  chime();
  notifyPhaseEnd();
  moveToNextPhase(phase === 'focus');
}

function moveToNextPhase(counted) {
  if (phase === 'focus') {
    if (counted && cycleCount >= settings.longBreakInterval) {
      cycleCount = 0;
      setPhase('long');
    } else {
      setPhase('short');
    }
  } else {
    setPhase('focus');
  }
  remainingMs = durationMs(phase);
  render();
  if (settings.autoStart) start();
}

function setPhase(p) {
  phase = p;
}

// ===== 渲染 =====
function render() {
  const total = durationMs(phase);
  const remain = Math.max(0, remainingMs);
  const mm = Math.floor(remain / 60000);
  const ss = Math.floor((remain % 60000) / 1000);
  timeEl.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  phaseLabelEl.textContent = PHASES[phase].label;
  ringEl.style.stroke = PHASE_COLOR[phase];
  ringEl.style.strokeDashoffset = CIRC * (1 - (total > 0 ? remain / total : 0));
  renderDots();
}

function renderDots() {
  const n = Math.max(1, settings.longBreakInterval);
  const done = Math.min(cycleCount, n);
  let html = '';
  for (let i = 0; i < n; i++) {
    html += `<span class="dot${i < done ? ' done' : ''}"></span>`;
  }
  dotsEl.innerHTML = html;
}

function updateStartBtn() {
  if (running) startBtn.textContent = '暂停';
  else if (remainingMs > 0 && remainingMs < durationMs(phase)) startBtn.textContent = '继续';
  else startBtn.textContent = '开始';
}

function updateToday() {
  todayCountEl.textContent = todayCount;
}

// ===== 提醒 =====
function notifyPhaseEnd() {
  const msgs = {
    focus: { title: '专注结束 🎉', body: '做得不错！休息一下吧。' },
    short: { title: '短休息结束', body: '准备开始下一轮专注吧！' },
    long: { title: '长休息结束', body: '精力充沛，开始专注吧！' },
  };
  window.api.timerFinished(msgs[phase]);
}

let audioCtx = null;
function chime() {
  if (settings.soundEnabled === false) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const t0 = now + i * 0.16;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  } catch (_) { /* 音频不可用时静默 */ }
}

// ===== 设置 =====
function applySettingsToUI() {
  inFocus.value = settings.focus;
  inShort.value = settings.shortBreak;
  inLong.value = settings.longBreak;
  inInterval.value = settings.longBreakInterval;
  inAutostart.checked = settings.autoStart;
  inSound.checked = settings.soundEnabled;
  inTop.checked = settings.alwaysOnTop;
}

function collectSettings() {
  settings = {
    ...settings,
    focus: numOf(inFocus, 1, 180, 25),
    shortBreak: numOf(inShort, 1, 60, 5),
    longBreak: numOf(inLong, 1, 90, 15),
    longBreakInterval: numOf(inInterval, 1, 12, 4),
    autoStart: inAutostart.checked,
    soundEnabled: inSound.checked,
    alwaysOnTop: inTop.checked,
  };
}

async function saveSettingsFromUI() {
  collectSettings();
  settings = await window.api.saveSettings(settings);
  if (!running) remainingMs = durationMs(phase);
  render();
  updateStartBtn();
  showSaveTip();
}

function showSaveTip() {
  const tip = document.getElementById('save-tip');
  tip.textContent = '已保存 ✓';
  tip.classList.add('show');
  setTimeout(() => tip.classList.remove('show'), 1600);
}

// ===== 统计 =====
function refreshStats() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    days.push({ key, count: stats[key] || 0, weekday: ['日', '一', '二', '三', '四', '五', '六'][d.getDay()] });
  }
  const max = Math.max(1, ...days.map((x) => x.count));
  chartEl.innerHTML = days
    .map(
      (x) => `
      <div class="bar-wrap">
        <span class="bar-value">${x.count || ''}</span>
        <div class="bar" style="height:${Math.round((x.count / max) * 100)}%"></div>
        <span class="bar-label">${x.weekday}</span>
      </div>`
    )
    .join('');
  const weekTotal = days.reduce((s, x) => s + x.count, 0);
  statsListEl.textContent = `本周共 ${weekTotal} 个番茄 · 今日 ${todayCount} 个`;
}

// ===== 事件绑定 =====
function bindEvents() {
  startBtn.addEventListener('click', () => (running ? pause() : start()));
  resetBtn.addEventListener('click', reset);
  skipBtn.addEventListener('click', skip);

  document.getElementById('btn-min').addEventListener('click', () => window.api.windowMinimize());
  document.getElementById('btn-close').addEventListener('click', () => window.api.windowClose());
  document.getElementById('btn-mini').addEventListener('click', () => window.api.toggleMini());
  window.api.onMiniChanged((mini) => document.body.classList.toggle('mini', mini));

  document.getElementById('btn-save').addEventListener('click', saveSettingsFromUI);

  inTop.addEventListener('change', () => {
    window.api.setAlwaysOnTop(inTop.checked);
    settings.alwaysOnTop = inTop.checked;
    window.api.saveSettings(settings);
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      panelSettings.classList.toggle('active', tab.dataset.tab === 'settings');
      const isStats = tab.dataset.tab === 'stats';
      panelStats.classList.toggle('active', isStats);
      if (isStats) refreshStats();
    });
  });
}

// ===== 启动 =====
async function init() {
  const data = await window.api.loadData();
  settings = data.settings;
  stats = data.stats;
  todayCount = data.todayCount;
  applySettingsToUI();
  if (settings.miniMode) document.body.classList.add('mini');
  remainingMs = durationMs(phase);
  updateToday();
  bindEvents();
  render();
  updateStartBtn();
  refreshStats();
}

init();
