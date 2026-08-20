const { contextBridge, ipcRenderer } = require('electron');

// 暴露给渲染进程的安全 API
contextBridge.exposeInMainWorld('api', {
  loadData: () => ipcRenderer.invoke('load-data'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  recordPomodoro: () => ipcRenderer.invoke('record-pomodoro'),
  timerFinished: (info) => ipcRenderer.send('timer-finished', info),
  toggleMini: () => ipcRenderer.invoke('toggle-mini'),
  onMiniChanged: (callback) =>
    ipcRenderer.on('mini-changed', (_e, mini) => callback(mini)),
  setAlwaysOnTop: (value) => ipcRenderer.send('set-always-on-top', value),
  windowMinimize: () => ipcRenderer.send('window-minimize'),
  windowClose: () => ipcRenderer.send('window-close'),
  appQuit: () => ipcRenderer.send('app-quit'),
});
