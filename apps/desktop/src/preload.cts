import { contextBridge, ipcRenderer } from 'electron';
import type { PetApi } from './pet-api';

const listen = <T,>(channel: string, callback: (value: T) => void) => {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

const api: PetApi = {
  hide: () => ipcRenderer.send('pet:hide'),
  onShow: (callback: () => void) => listen('pet:show', callback),
  onConfigure: (callback: () => void) => listen('pet:configure', callback),
};

contextBridge.exposeInMainWorld('joyRideDesktop', api);
