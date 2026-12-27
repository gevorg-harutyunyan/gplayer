const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', {
  load: f => ipcRenderer.invoke('load', f),
  stream: o => ipcRenderer.invoke('stream', o),
  subs: o => ipcRenderer.invoke('subs', o),
  thumb: o => ipcRenderer.invoke('thumb', o),
  pick: subs => ipcRenderer.invoke('pick', subs),
  initial: () => ipcRenderer.invoke('initial'),
  reveal: f => ipcRenderer.send('reveal', f),
  defaults: () => ipcRenderer.send('defaults'),
  playing: on => ipcRenderer.send('playing', on),
  win: (cmd, arg) => ipcRenderer.send('win', cmd, arg),
  pathOf: file => webUtils.getPathForFile(file),
  on: (ch, fn) => { if (['open', 'full', 'mini'].includes(ch)) ipcRenderer.on(ch, (_, a) => fn(a)); }
});
