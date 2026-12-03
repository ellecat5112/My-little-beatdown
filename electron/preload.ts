/**
 * Sandboxed preload: exposes a narrow, typed bridge (`window.mlbHost`) to the
 * renderer. No Node APIs leak into the game code.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { DisplayMode, MlbHostApi, UpdateStatus, UserFolder } from '../shared/host-api';

const api: MlbHostApi = {
  kind: 'electron',
  getPaths: () => ipcRenderer.invoke('mlb:getPaths'),
  getInfo: () => ipcRenderer.invoke('mlb:getInfo'),
  readUserJson: (rel: string) => ipcRenderer.invoke('mlb:readUserJson', rel),
  writeUserJson: (rel: string, data: unknown) => ipcRenderer.invoke('mlb:writeUserJson', rel, data),
  listUserFiles: (relDir: string) => ipcRenderer.invoke('mlb:listUserFiles', relDir),
  listAddons: () => ipcRenderer.invoke('mlb:listAddons'),
  openFolder: (which: UserFolder) => ipcRenderer.invoke('mlb:openFolder', which),
  setDisplayMode: (mode: DisplayMode) => ipcRenderer.invoke('mlb:setDisplayMode', mode),
  quit: () => ipcRenderer.send('mlb:quit'),
  lanServer: {
    start: (port: number, name: string) => ipcRenderer.invoke('mlb:lan:start', port, name),
    stop: () => ipcRenderer.invoke('mlb:lan:stop'),
    status: () => ipcRenderer.invoke('mlb:lan:status'),
  },
  updates: {
    status: () => ipcRenderer.invoke('mlb:update:status'),
    check: () => ipcRenderer.invoke('mlb:update:check'),
    download: () => ipcRenderer.invoke('mlb:update:download'),
    install: () => ipcRenderer.send('mlb:update:install'),
    openDownloadPage: () => ipcRenderer.invoke('mlb:update:page'),
    onStatus: (cb: (s: UpdateStatus) => void) => {
      ipcRenderer.on('mlb:update:status', (_e, s: UpdateStatus) => cb(s));
    },
  },
  uninstall: {
    info: () => ipcRenderer.invoke('mlb:uninstall:info'),
    run: () => ipcRenderer.invoke('mlb:uninstall:run'),
  },
};

contextBridge.exposeInMainWorld('mlbHost', api);
