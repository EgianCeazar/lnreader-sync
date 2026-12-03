// Messages between the main process and the plugin sandbox page.
//
// Source plugins are third-party code. They run in a hidden, sandboxed
// browser page with no Node.js access; anything they need from outside
// (network, storage, the in-app browser) goes through the narrow `host`
// bridge below, served by the main process.

/** What the main process keeps about a loaded plugin. */
export interface PluginMeta {
  id: string;
  name?: string;
  site?: string;
  version?: string;
  filters?: Record<string, unknown>;
  imageRequestInit?: { headers?: Record<string, string>; [k: string]: unknown };
  webStorageUtilized?: boolean;
  hasParsePage: boolean;
  hasResolveUrl: boolean;
}

/** A plugin method the main process may call. */
export type PluginMethod =
  | 'popularNovels'
  | 'parseNovel'
  | 'parsePage'
  | 'parseChapter'
  | 'searchNovels'
  | 'resolveUrl';

export interface HostError {
  message: string;
  name?: string;
  code?: string;
  status?: number;
  url?: string;
}

export type HostResult<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; error: HostError };

/** Request init after the sandbox flattened headers and body. */
export interface HostFetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: Uint8Array;
  redirect?: 'follow' | 'manual' | 'error';
}

export interface HostResponse {
  status: number;
  statusText: string;
  url: string;
  redirected: boolean;
  headers: [string, string][];
  body: Uint8Array;
}

export type StorageOp =
  | { op: 'get'; key: string }
  | { op: 'set'; key: string; value: string }
  | { op: 'remove'; key: string }
  | { op: 'keys' };

/** IPC channels used by the sandbox page (all checked against its sender). */
export const HOST_CHANNELS = {
  fetch: 'ph:fetch',
  webview: 'ph:webview',
  storage: 'ph:storage',
  urlencode: 'ph:urlencode',
} as const;

/** Plugin ids become folder names: letters, digits, dot, dash, underscore. */
export const isSafePluginId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[A-Za-z0-9._-]{1,100}$/.test(id) &&
  !/^\.+$/.test(id);
