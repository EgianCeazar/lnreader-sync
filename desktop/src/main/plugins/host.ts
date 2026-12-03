// Main-process side of the plugin sandbox (see src/shared/pluginHost.ts).
// Plugins run in a hidden sandboxed page; this owns that page, answers its
// bridge requests, and forwards method calls to it.
import { join } from 'node:path';
import {
  BrowserWindow,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import iconv from 'iconv-lite';
import {
  HOST_CHANNELS,
  isSafePluginId,
  type HostError,
  type HostFetchInit,
  type HostResponse,
  type HostResult,
  type PluginMeta,
  type PluginMethod,
  type StorageOp,
} from '@shared/pluginHost';
import { fetchApi } from './fetch';
import { store } from './storage';
import { fetchViaWebview } from './webview';

/** A plugin call that takes longer than this is treated as hung. */
const CALL_TIMEOUT_MS = 3 * 60 * 1000;

/** Rebuilds an Error thrown inside the sandbox, keeping its plugin error code. */
function toError(e: HostError): Error {
  const err = new Error(e.message) as Error & {
    code?: string;
    status?: number;
    url?: string;
  };
  if (e.name) err.name = e.name;
  if (e.code) err.code = e.code;
  if (e.status !== undefined) err.status = e.status;
  if (e.url) err.url = e.url;
  return err;
}

/** Sandbox pages currently running (bridge requests are only taken from these). */
const hostContents = new Set<Electron.WebContents>();
const fromHost = (e: IpcMainEvent | IpcMainInvokeEvent) =>
  hostContents.has(e.sender);

let handlersRegistered = false;
function registerHandlers() {
  if (handlersRegistered) return;
  handlersRegistered = true;

  ipcMain.handle(
    HOST_CHANNELS.fetch,
    async (e, url: string, init: HostFetchInit): Promise<HostResponse> => {
      if (!fromHost(e)) throw new Error('Not allowed');
      if (!/^https?:\/\//i.test(url))
        throw new Error(`Only web addresses can be fetched: ${url}`);
      const res = await fetchApi(url, {
        method: init.method,
        headers: init.headers,
        body: init.body as BodyInit | undefined,
        redirect: init.redirect,
      });
      return {
        status: res.status,
        statusText: res.statusText,
        url: res.url || url,
        redirected: res.redirected,
        headers: [...res.headers.entries()],
        body: new Uint8Array(await res.arrayBuffer()),
      };
    },
  );

  ipcMain.handle(
    HOST_CHANNELS.webview,
    (e, url: string, site: string | undefined, options) => {
      if (!fromHost(e)) throw new Error('Not allowed');
      return fetchViaWebview(url, site, options ?? {});
    },
  );

  ipcMain.on(HOST_CHANNELS.storage, (e, pluginId: string, op: StorageOp) => {
    if (!fromHost(e) || !isSafePluginId(pluginId)) {
      e.returnValue = undefined;
      return;
    }
    switch (op.op) {
      case 'get':
        e.returnValue = store.getString(pluginId + op.key);
        break;
      case 'set':
        store.set(pluginId + op.key, String(op.value));
        e.returnValue = true;
        break;
      case 'remove':
        store.remove(pluginId + op.key);
        e.returnValue = true;
        break;
      case 'keys':
        e.returnValue = store
          .getAllKeys()
          .filter(k => k.startsWith(pluginId))
          .map(k => k.slice(pluginId.length));
        break;
      default:
        e.returnValue = undefined;
    }
  });

  ipcMain.on(
    HOST_CHANNELS.urlencode,
    (e, mode: 'encode' | 'decode', text: string, charset: string) => {
      if (!fromHost(e)) {
        e.returnValue = '';
        return;
      }
      try {
        if (mode === 'encode') {
          e.returnValue = [...iconv.encode(String(text), charset)]
            .map(b =>
              /[A-Za-z0-9\-_.!~*'()]/.test(String.fromCharCode(b))
                ? String.fromCharCode(b)
                : '%' + b.toString(16).toUpperCase().padStart(2, '0'),
            )
            .join('');
        } else {
          const bytes: number[] = [];
          const s = String(text).replace(/\+/g, ' ');
          for (let i = 0; i < s.length; i++) {
            if (s[i] === '%' && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
              bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
              i += 2;
            } else {
              bytes.push(...Buffer.from(s[i], 'utf8'));
            }
          }
          e.returnValue = iconv.decode(Buffer.from(bytes), charset);
        }
      } catch {
        e.returnValue = text;
      }
    },
  );
}

export interface PluginHostPaths {
  /** The sandbox page (built from src/renderer/pluginHost.html). */
  page: string;
  /** Its preload script (built from src/preload/pluginHost.ts). */
  preload: string;
}

export class PluginHost {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> | null = null;
  /** Plugins the current page has loaded; cleared when the page is replaced. */
  private loaded = new Set<string>();
  /** Called when the page was replaced, so callers re-load plugins. */
  onReset: () => void = () => {};

  constructor(
    private paths: PluginHostPaths = {
      page: join(__dirname, '../renderer/pluginHost.html'),
      preload: join(__dirname, '../preload/pluginHost.js'),
    },
  ) {}

  private start(): Promise<void> {
    registerHandlers();
    if (this.ready) return this.ready;
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: this.paths.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Its own storage partition: nothing shared with the app's pages.
        partition: 'pluginhost',
        backgroundThrottling: false,
      },
    });
    this.win = win;
    this.loaded.clear();
    const contents = win.webContents;
    hostContents.add(contents);
    contents.once('destroyed', () => hostContents.delete(contents));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    const reset = () => {
      if (this.win !== win) return;
      this.win = null;
      this.ready = null;
      this.loaded.clear();
      if (!win.isDestroyed()) win.destroy();
      this.onReset();
    };
    win.webContents.on('render-process-gone', reset);
    win.on('closed', reset);

    const url = process.env.ELECTRON_RENDERER_URL;
    this.ready = (
      url
        ? win.loadURL(url.replace(/\/?$/, '/pluginHost.html'))
        : win.loadFile(this.paths.page)
    ).then(async () => {
      // Wait for the module script to install the API.
      for (let i = 0; i < 100; i++) {
        if (await win.webContents.executeJavaScript('!!window.__ph')) return;
        await new Promise(r => setTimeout(r, 50));
      }
      throw new Error('Plugin sandbox did not start');
    });
    this.ready.catch(() => reset());
    return this.ready;
  }

  private async exec<T>(expr: string, timeoutMs: number): Promise<T> {
    await this.start();
    const win = this.win!;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // A plugin stuck in a loop blocks the whole page: replace it.
        if (!win.isDestroyed()) win.webContents.forcefullyCrashRenderer();
        reject(new Error('The source took too long to answer.'));
      }, timeoutMs);
    });
    try {
      const result = (await Promise.race([
        win.webContents.executeJavaScript(expr, true),
        timeout,
      ])) as HostResult<T>;
      if (!result.ok) throw toError(result.error);
      return result.value;
    } finally {
      clearTimeout(timer);
    }
  }

  isLoaded(id: string) {
    return !!this.win && this.loaded.has(id);
  }

  async load(id: string, code: string): Promise<PluginMeta> {
    if (!isSafePluginId(id)) throw new Error(`Invalid plugin id "${id}"`);
    const meta = await this.exec<PluginMeta>(
      `__ph.load(${JSON.stringify(id)}, ${JSON.stringify(code)})`,
      30 * 1000,
    );
    this.loaded.add(id);
    return meta;
  }

  unload(id: string) {
    this.loaded.delete(id);
    if (this.win && !this.win.isDestroyed())
      this.win.webContents
        .executeJavaScript(`__ph.unload(${JSON.stringify(id)})`)
        .catch(() => {});
  }

  call<T>(id: string, method: PluginMethod, args: unknown[]): Promise<T> {
    return this.exec<T>(
      `__ph.call(${JSON.stringify(id)}, ${JSON.stringify(
        method,
      )}, ${JSON.stringify(args)})`,
      CALL_TIMEOUT_MS,
    );
  }

  destroy() {
    const win = this.win;
    this.win = null;
    this.ready = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
