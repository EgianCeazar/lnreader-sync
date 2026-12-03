// Bridge for the plugin sandbox page: the only way plugin code can reach
// outside its page. Every channel is checked against the sender in main.
import { contextBridge, ipcRenderer } from 'electron';
import {
  HOST_CHANNELS,
  type HostFetchInit,
  type HostResponse,
  type StorageOp,
} from '@shared/pluginHost';

const host = {
  fetch: (url: string, init: HostFetchInit): Promise<HostResponse> =>
    ipcRenderer.invoke(HOST_CHANNELS.fetch, url, init),
  fetchViaWebview: (
    url: string,
    site: string | undefined,
    options: unknown,
  ): Promise<unknown> =>
    ipcRenderer.invoke(HOST_CHANNELS.webview, url, site, options),
  /** Synchronous, because plugins call storage.get() without await. */
  storage: (pluginId: string, op: StorageOp): unknown =>
    ipcRenderer.sendSync(HOST_CHANNELS.storage, pluginId, op),
  /** Non-UTF-8 URL encoding needs iconv, which lives in main. */
  urlencode: (
    mode: 'encode' | 'decode',
    text: string,
    charset: string,
  ): string =>
    ipcRenderer.sendSync(HOST_CHANNELS.urlencode, mode, text, charset),
};

export type HostBridge = typeof host;

contextBridge.exposeInMainWorld('host', host);
