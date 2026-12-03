// Browser windows for plugins: a hidden one for `fetchViaWebview`, and a
// visible one where the user can pass Cloudflare checks or log in.
import { BrowserWindow } from 'electron';
import { isChallengeHtml } from '@shared/pluginError';
import {
  store,
  WEBVIEW_LOCAL_STORAGE,
  WEBVIEW_SESSION_STORAGE,
} from './storage';

export interface HiddenWebviewFetchOptions {
  waitForSelector?: string;
  timeoutMs?: number;
  settleMs?: number;
  userAgent?: string;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function assertSameSite(url: string, site?: string) {
  if (!site) return;
  const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  if (host(url) !== host(site) && !host(url).endsWith('.' + host(site))) {
    throw new Error(`fetchViaWebview: ${url} is not on ${site}`);
  }
}

// One hidden page at a time, like the Android app.
let queue: Promise<unknown> = Promise.resolve();

export function fetchViaWebview(
  url: string,
  site: string | undefined,
  options: HiddenWebviewFetchOptions = {},
) {
  assertSameSite(url, site);
  const run = async () => {
    const timeoutMs = options.timeoutMs ?? 20000;
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        javascript: true,
      },
    });
    try {
      await win
        .loadURL(
          url,
          options.userAgent ? { userAgent: options.userAgent } : undefined,
        )
        .catch(() => {});
      const deadline = Date.now() + timeoutMs;
      let html = '';
      let title = '';
      while (Date.now() < deadline) {
        [html, title] = await win.webContents.executeJavaScript(
          '[document.documentElement.outerHTML, document.title]',
        );
        const ready = options.waitForSelector
          ? await win.webContents.executeJavaScript(
              `!!document.querySelector(${JSON.stringify(
                options.waitForSelector,
              )})`,
            )
          : !isChallengeHtml(html);
        if (ready) {
          if (options.settleMs) {
            await sleep(options.settleMs);
            [html, title] = await win.webContents.executeJavaScript(
              '[document.documentElement.outerHTML, document.title]',
            );
          }
          return { ok: true, url: win.webContents.getURL(), html, title };
        }
        await sleep(500);
      }
      return { ok: false, url: win.webContents.getURL(), html, title };
    } finally {
      win.destroy();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

/**
 * Opens the site in a normal window. Cookies are shared with plugin
 * requests. When the window closes, the page's web storage is saved for
 * plugins that read it (`webStorageUtilized`).
 */
export function openSiteWindow(
  url: string,
  pluginId: string,
  parent?: BrowserWindow,
) {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    parent,
    title: url,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  win.setMenuBarVisibility(false);
  let saved = false;
  win.on('close', e => {
    if (saved) return;
    e.preventDefault();
    win.webContents
      .executeJavaScript(
        '[JSON.stringify(localStorage), JSON.stringify(sessionStorage)]',
      )
      .then(([local, sess]: [string, string]) => {
        store.set(pluginId + WEBVIEW_LOCAL_STORAGE, local);
        store.set(pluginId + WEBVIEW_SESSION_STORAGE, sess);
      })
      .catch(() => {})
      .finally(() => {
        saved = true;
        win.close();
      });
  });
  win.loadURL(url);
  return win;
}
