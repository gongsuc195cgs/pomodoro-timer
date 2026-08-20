const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

// ---------- 常量 ----------
const NORMAL_SIZE = { width: 400, height: 620 };
const MINI_SIZE = { width: 300, height: 200 };

// 用户数据存放于系统可写目录（userData），安装到 Program Files 后仍可写入
const dataDir = app.getPath('userData');
const settingsPath = path.join(dataDir, 'settings.json');
const statsPath = path.join(dataDir, 'stats.json');
const iconPath = path.join(__dirname, 'assets', 'icon.png');
const trayPath = path.join(__dirname, 'assets', 'tray.png');

const DEFAULT_SETTINGS = {
  focus: 25,
  shortBreak: 5,
  longBreak: 15,
  longBreakInterval: 4,
  autoStart: false,
  soundEnabled: true,
  alwaysOnTop: false,
  miniMode: false,
};

// ---------- 数据持久化 ----------
function ensureDataDir() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (_) { /* 损坏时回退默认 */ }
  return fallback;
}

function writeJson(file, data) {
  ensureDataDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(settingsPath, {}) };
}

function loadStats() {
  return readJson(statsPath, {});
}

function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function recordPomodoro() {
  const stats = loadStats();
  const t = todayStr();
  stats[t] = (stats[t] || 0) + 1;
  writeJson(statsPath, stats);
  updateTrayTip(stats[t] || 0);
  return { stats, todayCount: stats[t] || 0 };
}

// ---------- 全局状态 ----------
let mainWindow = null;
let tray = null;
let isQuitting = false;
let isMini = false;

function getIcon() {
  return nativeImage.createFromPath(iconPath);
}

// ---------- 窗口 ----------
function createWindow() {
  const settings = loadSettings();
  isMini = !!settings.miniMode;
  const size = isMini ? MINI_SIZE : NORMAL_SIZE;

  mainWindow = new BrowserWindow({
    width: size.width,
    height: size.height,
    resizable: false,
    frame: false,
    show: false,
    alwaysOnTop: !!settings.alwaysOnTop,
    icon: getIcon(),
    backgroundColor: '#14161c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.center();
  });

  // 关闭按钮 = 隐藏到托盘（除非真正退出）
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function applyMiniMode(mini) {
  isMini = mini;
  if (!mainWindow) return;
  const size = mini ? MINI_SIZE : NORMAL_SIZE;
  // Windows 会把最小尺寸固定在当前窗口尺寸上，缩放前先重置，否则无法缩小
  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(0, 0);
  mainWindow.setSize(size.width, size.height, false);
  mainWindow.setResizable(false);
  const s = loadSettings();
  s.miniMode = mini;
  writeJson(settingsPath, s);
  mainWindow.webContents.send('mini-changed', mini);
}

// ---------- 托盘 ----------
function createTray() {
  tray = new Tray(nativeImage.createFromPath(trayPath));
  const menu = Menu.buildFromTemplate([
    { label: '显示窗口', click: showWindow },
    { type: 'separator' },
    {
      label: '退出',
      click: () => { isQuitting = true; app.quit(); },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', showWindow);
  updateTrayTip(loadStats()[todayStr()] || 0);
}

function updateTrayTip(count) {
  if (tray) tray.setToolTip(`番茄钟 · 今日已完成 ${count} 个番茄`);
}

// ---------- IPC ----------
function setupIpc() {
  ipcMain.handle('load-data', () => {
    const settings = loadSettings();
    const stats = loadStats();
    return { settings, stats, todayCount: stats[todayStr()] || 0 };
  });

  ipcMain.handle('save-settings', (_e, incoming) => {
    const merged = { ...DEFAULT_SETTINGS, ...incoming };
    writeJson(settingsPath, merged);
    if (mainWindow) mainWindow.setAlwaysOnTop(!!merged.alwaysOnTop);
    if (!!merged.miniMode !== isMini) applyMiniMode(!!merged.miniMode);
    return merged;
  });

  ipcMain.handle('record-pomodoro', () => recordPomodoro());

  ipcMain.handle('toggle-mini', () => {
    applyMiniMode(!isMini);
    return isMini;
  });

  ipcMain.on('set-always-on-top', (_e, v) => {
    if (mainWindow) mainWindow.setAlwaysOnTop(!!v);
  });

  ipcMain.on('window-minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('window-close', () => mainWindow && mainWindow.hide());
  ipcMain.on('app-quit', () => { isQuitting = true; app.quit(); });

  // 阶段结束 → 系统通知（提示音由渲染进程负责）
  ipcMain.on('timer-finished', (_e, info) => {
    if (Notification.isSupported()) {
      const n = new Notification({
        title: (info && info.title) || '番茄钟',
        body: (info && info.body) || '时间到！',
        icon: getIcon(),
        silent: true,
      });
      n.show();
    }
  });
}

// ---------- 应用生命周期 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.pomodoro.timer');

  app.on('second-instance', () => showWindow());

  app.whenReady().then(() => {
    setupIpc();
    createWindow();
    createTray();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showWindow();
    });
  });

  // 保持后台运行（配合托盘），不因窗口关闭而退出
  app.on('window-all-closed', () => {});
}
