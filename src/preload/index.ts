import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type { LibrarySnapshot, ScanProgress, VolnaApi } from '@shared/types';

const api: VolnaApi = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  scanLibrary: (options) => ipcRenderer.invoke('library:scan', options ?? {}),
  pickFolder: () => ipcRenderer.invoke('library:pickFolder'),
  addFolder: (folder) => ipcRenderer.invoke('library:addFolder', folder),
  removeFolder: (folder) => ipcRenderer.invoke('library:removeFolder', folder),
  saveUser: (user) => ipcRenderer.send('state:save', user),
  pickCover: (albumId) => ipcRenderer.invoke('cover:pick', albumId),
  showItemInFolder: (trackId) => ipcRenderer.invoke('shell:showItem', trackId),
  openDataFolder: () => ipcRenderer.invoke('shell:openDataFolder'),
  onScanProgress: (callback) => {
    const listener = (_event: IpcRendererEvent, progress: ScanProgress) => callback(progress);
    ipcRenderer.on('scan:progress', listener);
    return () => {
      ipcRenderer.removeListener('scan:progress', listener);
    };
  },
  onLibraryUpdated: (callback) => {
    const listener = (_event: IpcRendererEvent, library: LibrarySnapshot) => callback(library);
    ipcRenderer.on('library:updated', listener);
    return () => {
      ipcRenderer.removeListener('library:updated', listener);
    };
  }
};

contextBridge.exposeInMainWorld('volna', api);
