// Plugin sandbox page. Runs source plugins (third-party code) in a hidden,
// sandboxed page without Node.js; see src/shared/pluginHost.ts.
import { load } from 'cheerio';
import { Parser } from 'htmlparser2';
import dayjs from 'dayjs';
import protobuf from 'protobufjs';
import { gcm } from '@noble/ciphers/aes.js';
import { utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils.js';
import * as pluginError from '@shared/pluginError';
import type {
  HostError,
  HostFetchInit,
  HostResponse,
  HostResult,
  PluginMeta,
  PluginMethod,
  StorageOp,
} from '@shared/pluginHost';

interface HostBridge {
  fetch(url: string, init: HostFetchInit): Promise<HostResponse>;
  fetchViaWebview(
    url: string,
    site: string | undefined,
    options: unknown,
  ): Promise<unknown>;
  storage(pluginId: string, op: StorageOp): unknown;
  urlencode(mode: 'encode' | 'decode', text: string, charset: string): string;
}
const host = (window as unknown as { host: HostBridge }).host;

// ---------- network ----------

const NULL_BODY = new Set([101, 103, 204, 205, 304]);

async function flattenInit(init: RequestInit = {}): Promise<HostFetchInit> {
  // new Headers() keeps headers a browser request would drop (Cookie,
  // Origin, Referer...), which plugins written for Android rely on.
  const headers: Record<string, string> = {};
  new Headers(init.headers ?? {}).forEach((v, k) => (headers[k] = v));
  let body: Uint8Array | undefined;
  if (init.body != null) {
    const packed = new Response(init.body as BodyInit);
    body = new Uint8Array(await packed.arrayBuffer());
    const type = packed.headers.get('content-type');
    if (type && !headers['content-type']) headers['content-type'] = type;
  }
  return {
    method: init.method,
    headers,
    body,
    redirect: init.redirect,
  };
}

function toResponse(r: HostResponse): Response {
  const status = r.status >= 200 && r.status <= 599 ? r.status : 500;
  const res = new Response(
    NULL_BODY.has(r.status) ? null : (r.body as BodyInit),
    {
      status,
      statusText: r.statusText,
      headers: r.headers,
    },
  );
  Object.defineProperty(res, 'url', { value: r.url });
  Object.defineProperty(res, 'redirected', { value: r.redirected });
  return res;
}

async function fetchApi(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  if (input instanceof Request) {
    init = {
      method: input.method,
      headers: input.headers,
      body: input.method === 'GET' ? undefined : await input.arrayBuffer(),
      ...init,
    };
    input = input.url;
  }
  return toResponse(await host.fetch(String(input), await flattenInit(init)));
}

async function fetchText(
  url: string,
  init?: RequestInit,
  encoding?: string,
): Promise<string> {
  try {
    const res = await fetchApi(url, init);
    if (!res.ok) return '';
    return new TextDecoder(encoding || 'utf-8').decode(await res.arrayBuffer());
  } catch {
    return '';
  }
}

interface ProtoRequestInit {
  proto: string;
  requestType: string;
  requestData?: unknown;
  responseType: string;
}

/** gRPC-web style request, same framing as LNReader's fetchProto. */
async function fetchProto(
  protoInit: ProtoRequestInit,
  url: string,
  init?: RequestInit,
) {
  const root = protobuf.parse(protoInit.proto).root;
  const RequestMessage = root.lookupType(protoInit.requestType);
  if (RequestMessage.verify(protoInit.requestData as object))
    throw new Error('Invalid Proto');
  const encoded = RequestMessage.encode(
    protoInit.requestData as object,
  ).finish();
  const body = new Uint8Array(5 + encoded.length);
  new DataView(body.buffer).setUint32(1, encoded.length);
  body.set(encoded, 5);
  const res = await fetchApi(url, { ...init, method: 'POST', body });
  const payload = new Uint8Array(await res.arrayBuffer());
  const length = new DataView(payload.buffer).getUint32(1);
  const ResponseMessage = root.lookupType(protoInit.responseType);
  return ResponseMessage.decode(payload.slice(5, 5 + length));
}

// ---------- storage (kept by main, per plugin) ----------

const PLUGIN_STORAGE = '_DB_';

class Storage {
  #id: string;
  constructor(id: string) {
    this.#id = id;
  }
  set(key: string, value: unknown, expires?: Date | number) {
    const item = {
      created: new Date(),
      value,
      expires: expires instanceof Date ? expires.getTime() : expires,
    };
    host.storage(this.#id, {
      op: 'set',
      key: PLUGIN_STORAGE + key,
      value: JSON.stringify(item),
    });
  }
  get(key: string, raw?: boolean) {
    const s = host.storage(this.#id, { op: 'get', key: PLUGIN_STORAGE + key });
    if (typeof s !== 'string') return undefined;
    const item = JSON.parse(s) as { value: unknown; expires?: number };
    if (item.expires && Date.now() > item.expires) {
      this.delete(key);
      return undefined;
    }
    return raw ? item : item.value;
  }
  delete(key: string) {
    host.storage(this.#id, { op: 'remove', key: PLUGIN_STORAGE + key });
  }
  clearAll() {
    this.getAllKeys().forEach(k => this.delete(k));
  }
  getAllKeys(): string[] {
    const keys = host.storage(this.#id, { op: 'keys' }) as string[];
    return keys
      .filter(k => k.startsWith(PLUGIN_STORAGE))
      .map(k => k.slice(PLUGIN_STORAGE.length));
  }
}

const webStorage = (suffix: string) =>
  class {
    #id: string;
    constructor(id: string) {
      this.#id = id;
    }
    get() {
      const d = host.storage(this.#id, { op: 'get', key: suffix });
      return typeof d === 'string' ? JSON.parse(d) : undefined;
    }
  };
const LocalStorage = webStorage('_LocalStorage');
const SessionStorage = webStorage('_SessionStorage');

// ---------- helper libraries plugins may require ----------

const isUrlAbsolute = (url: string) => {
  if (!url) return false;
  if (url.indexOf('//') === 0) return true;
  if (url.indexOf('://') === -1) return false;
  if (url.indexOf('.') === -1) return false;
  if (url.indexOf('/') === -1) return false;
  if (url.indexOf(':') > url.indexOf('/')) return false;
  return url.indexOf('://') < url.indexOf('.');
};

const isUtf8 = (charset?: string) =>
  !charset || /^utf-?8$/i.test(charset.trim());

const urlencode = {
  encode: (text: string, charset?: string) =>
    isUtf8(charset)
      ? encodeURIComponent(text)
      : host.urlencode('encode', text, charset!),
  decode: (text: string, charset?: string) =>
    isUtf8(charset)
      ? decodeURIComponent(text)
      : host.urlencode('decode', text, charset!),
};

const packages: Record<string, unknown> = {
  htmlparser2: { Parser },
  cheerio: { load },
  dayjs,
  urlencode,
  '@libs/novelStatus': { NovelStatus: pluginError.NovelStatus },
  '@libs/pluginError': pluginError,
  '@libs/isAbsoluteUrl': { isUrlAbsolute },
  '@libs/filterInputs': {
    FilterTypes: {
      TextInput: 'Text',
      Picker: 'Picker',
      CheckboxGroup: 'Checkbox',
      Switch: 'Switch',
      ExcludableCheckboxGroup: 'XCheckbox',
      MultiText: 'MultiText',
    },
  },
  '@libs/defaultCover': {
    defaultCover:
      'https://github.com/lnreader/lnreader-plugins/blob/master/public/static/coverNotAvailable.webp?raw=true',
  },
  '@libs/aes': { gcm },
  '@libs/utils': { utf8ToBytes, bytesToUtf8 },
};

// ---------- plugins ----------

type Plugin = Record<string, unknown> & {
  site?: string;
  [m: string]: unknown;
};
const plugins = new Map<string, Plugin>();

function loadPlugin(id: string, code: string): PluginMeta {
  const site = () => plugins.get(id)?.site;
  const require = (name: string) => {
    if (name === '@libs/storage')
      return {
        storage: new Storage(id),
        localStorage: new LocalStorage(id),
        sessionStorage: new SessionStorage(id),
      };
    if (name === '@libs/fetch')
      return {
        fetchApi,
        fetchText,
        fetchProto,
        fetchViaWebview: (url: string, options?: unknown) =>
          host.fetchViaWebview(url, site(), options),
      };
    if (!(name in packages))
      throw new Error(`Plugin ${id} requires unknown module "${name}"`);
    return packages[name];
  };
  // Same wrapper as LNReader's pluginManager.initPlugin.
  const plugin = Function(
    'require',
    'module',
    `const exports = module.exports = {};\n${code};\nreturn exports.default`,
  )(require, {}) as Plugin | undefined;
  if (!plugin || typeof plugin.parseNovel !== 'function')
    throw new Error(`Plugin ${id} did not load`);
  plugins.set(id, plugin);
  return plain({
    id,
    name: plugin.name,
    site: plugin.site,
    version: plugin.version,
    filters: plugin.filters,
    imageRequestInit: plugin.imageRequestInit,
    webStorageUtilized: plugin.webStorageUtilized,
    hasParsePage: typeof plugin.parsePage === 'function',
    hasResolveUrl: typeof plugin.resolveUrl === 'function',
  }) as PluginMeta;
}

/** Results cross to main as JSON: plain data only. */
const plain = (v: unknown) =>
  v === undefined ? undefined : JSON.parse(JSON.stringify(v));

const toHostError = (e: unknown): HostError => {
  if (e instanceof Error) {
    const x = e as Error & { code?: unknown; status?: unknown; url?: unknown };
    return {
      message: e.message,
      name: e.name,
      code: typeof x.code === 'string' ? x.code : undefined,
      status: typeof x.status === 'number' ? x.status : undefined,
      url: typeof x.url === 'string' ? x.url : undefined,
    };
  }
  return { message: String(e) };
};

const METHODS: readonly PluginMethod[] = [
  'popularNovels',
  'parseNovel',
  'parsePage',
  'parseChapter',
  'searchNovels',
  'resolveUrl',
];

(window as unknown as { __ph: unknown }).__ph = {
  load(id: string, code: string): HostResult<PluginMeta> {
    try {
      return { ok: true, value: loadPlugin(id, code) };
    } catch (e) {
      return { ok: false, error: toHostError(e) };
    }
  },
  unload(id: string) {
    plugins.delete(id);
  },
  async call(
    id: string,
    method: PluginMethod,
    args: unknown[],
  ): Promise<HostResult> {
    try {
      const plugin = plugins.get(id);
      if (!plugin) throw new Error(`Plugin "${id}" is not loaded`);
      const fn = plugin[method];
      if (!METHODS.includes(method) || typeof fn !== 'function')
        throw new Error(`Plugin ${id} has no ${method}()`);
      const value = await (fn as (...a: unknown[]) => unknown).apply(
        plugin,
        args,
      );
      return { ok: true, value: plain(value) };
    } catch (e) {
      return { ok: false, error: toHostError(e) };
    }
  },
};
