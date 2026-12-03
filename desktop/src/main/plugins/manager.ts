// Loads and runs LNReader plugins (from lnreader-plugins or any compatible
// repository) the same way the Android app does: the plugin bundle is plain
// CommonJS that `require`s a fixed set of helper libraries.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { load } from 'cheerio';
import { Parser } from 'htmlparser2';
import dayjs from 'dayjs';
import { encode, decode } from 'urlencode';
import { gcm } from '@noble/ciphers/aes.js';
import { utf8ToBytes, bytesToUtf8 } from '@noble/ciphers/utils.js';
import type { InstalledPlugin, NovelItem, PluginItem } from '@shared/types';
import {
  fetchApi,
  fetchProto,
  fetchText,
  getUserAgent,
  downloadToBuffer,
} from './fetch';
import * as pluginError from './pluginError';
import {
  LocalStorage,
  SessionStorage,
  Storage,
  removePluginKeys,
} from './storage';
import { fetchViaWebview, type HiddenWebviewFetchOptions } from './webview';

export interface SourceChapter {
  name: string;
  path: string;
  chapterNumber?: number;
  releaseTime?: string;
  page?: string;
  scanlator?: string | string[];
}

export interface SourceNovel extends NovelItem {
  genres?: string;
  summary?: string;
  author?: string;
  artist?: string;
  status?: string;
  chapters: SourceChapter[];
  totalPages?: number;
}

export interface Plugin extends PluginItem {
  imageRequestInit?: { headers?: Record<string, string>; [k: string]: unknown };
  filters?: Record<string, unknown>;
  popularNovels(
    page: number,
    options?: { showLatestNovels?: boolean; filters?: unknown },
  ): Promise<NovelItem[]>;
  parseNovel(path: string): Promise<SourceNovel>;
  parsePage?(
    path: string,
    page: string,
  ): Promise<{ chapters: SourceChapter[] }>;
  parseChapter(path: string): Promise<string>;
  searchNovels(term: string, page: number): Promise<NovelItem[]>;
  resolveUrl?(path: string, isNovel?: boolean): string;
  webStorageUtilized?: boolean;
}

const isUrlAbsolute = (url: string) => {
  if (!url) return false;
  if (url.indexOf('//') === 0) return true;
  if (url.indexOf('://') === -1) return false;
  if (url.indexOf('.') === -1) return false;
  if (url.indexOf('/') === -1) return false;
  if (url.indexOf(':') > url.indexOf('/')) return false;
  return url.indexOf('://') < url.indexOf('.');
};

/** True when version a is newer than b ("1.0.10" > "1.0.9"). */
export const newer = (a: string, b: string) => {
  const pa = a
    .replace(/[^\d.]/g, '')
    .split('.')
    .map(Number);
  const pb = b
    .replace(/[^\d.]/g, '')
    .split('.')
    .map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
};

const FilterTypes = {
  TextInput: 'Text',
  Picker: 'Picker',
  CheckboxGroup: 'Checkbox',
  Switch: 'Switch',
  ExcludableCheckboxGroup: 'XCheckbox',
  MultiText: 'MultiText',
};

const defaultCover =
  'https://github.com/lnreader/lnreader-plugins/blob/master/public/static/coverNotAvailable.webp?raw=true';

const packages: Record<string, unknown> = {
  htmlparser2: { Parser },
  cheerio: { load },
  dayjs,
  urlencode: { encode, decode },
  '@libs/novelStatus': { NovelStatus: pluginError.NovelStatus },
  '@libs/pluginError': pluginError,
  '@libs/isAbsoluteUrl': { isUrlAbsolute },
  '@libs/filterInputs': { FilterTypes },
  '@libs/defaultCover': { defaultCover },
  '@libs/aes': { gcm },
  '@libs/utils': { utf8ToBytes, bytesToUtf8 },
};

export class PluginManager {
  private plugins = new Map<string, Plugin>();
  private registryFile: string;

  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
    this.registryFile = join(dir, 'installed.json');
  }

  // ---------- registry of installed plugins ----------
  getInstalled(): PluginItem[] {
    if (!existsSync(this.registryFile)) return [];
    try {
      return JSON.parse(readFileSync(this.registryFile, 'utf8'));
    } catch {
      return [];
    }
  }
  private setInstalled(list: PluginItem[]) {
    writeFileSync(this.registryFile, JSON.stringify(list, null, 2));
  }

  listInstalled(available: PluginItem[] = []): InstalledPlugin[] {
    const byId = new Map(available.map(p => [p.id, p]));
    return this.getInstalled().map(p => {
      const remote = byId.get(p.id);
      const loaded = this.plugins.get(p.id);
      return {
        ...p,
        hasUpdate: remote ? newer(remote.version, p.version) : false,
        hasFilters: !!loaded?.filters && Object.keys(loaded.filters).length > 0,
      };
    });
  }

  // ---------- loading ----------
  private init(pluginId: string, code: string): Plugin {
    const site = () => this.plugins.get(pluginId)?.site;
    const _require = (name: string) => {
      if (name === '@libs/storage') {
        return {
          storage: new Storage(pluginId),
          localStorage: new LocalStorage(pluginId),
          sessionStorage: new SessionStorage(pluginId),
        };
      }
      if (name === '@libs/fetch') {
        return {
          fetchApi,
          fetchText,
          fetchProto,
          fetchViaWebview: (url: string, options?: HiddenWebviewFetchOptions) =>
            fetchViaWebview(url, site(), options),
        };
      }
      if (!(name in packages))
        throw new Error(`Plugin ${pluginId} requires unknown module "${name}"`);
      return packages[name];
    };
    // Same wrapper as LNReader's pluginManager.initPlugin.
    const plugin: Plugin = Function(
      'require',
      'module',
      `const exports = module.exports = {};\n${code};\nreturn exports.default`,
    )(_require, {});
    if (!plugin || typeof plugin.parseNovel !== 'function') {
      throw new Error(`Plugin ${pluginId} did not load`);
    }
    plugin.imageRequestInit ??= {};
    plugin.imageRequestInit.headers ??= {};
    const hasUA = Object.keys(plugin.imageRequestInit.headers).some(
      h => h.toLowerCase() === 'user-agent',
    );
    if (!hasUA) plugin.imageRequestInit.headers['User-Agent'] = getUserAgent();
    return plugin;
  }

  loadAll() {
    for (const item of this.getInstalled()) {
      try {
        this.load(item.id);
      } catch (e) {
        console.error('Could not load plugin', item.id, e);
      }
    }
  }

  load(id: string): Plugin {
    const cached = this.plugins.get(id);
    if (cached) return cached;
    const file = join(this.dir, id, 'index.js');
    if (!existsSync(file)) throw new Error(`Plugin "${id}" is not installed`);
    const plugin = this.init(id, readFileSync(file, 'utf8'));
    this.plugins.set(id, plugin);
    return plugin;
  }

  get(id: string): Plugin {
    return this.load(id);
  }

  isInstalled(id: string) {
    return this.getInstalled().some(p => p.id === id);
  }

  getCustomCSS(id: string): string | null {
    const file = join(this.dir, id, 'custom.css');
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  }

  // ---------- install / uninstall ----------
  async install(item: PluginItem): Promise<InstalledPlugin> {
    const res = await fetchApi(item.url, {
      headers: { pragma: 'no-cache', 'cache-control': 'no-cache' },
    });
    if (!res.ok)
      throw new Error(`Download failed (${res.status}) for ${item.url}`);
    const code = await res.text();
    const plugin = this.init(item.id, code);
    const pluginDir = join(this.dir, item.id);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(join(pluginDir, 'index.js'), code);
    for (const [url, name] of [
      [item.customJS, 'custom.js'],
      [item.customCSS, 'custom.css'],
    ] as const) {
      const target = join(pluginDir, name);
      if (url) writeFileSync(target, await downloadToBuffer(url));
      else if (existsSync(target)) rmSync(target);
    }
    this.plugins.set(item.id, plugin);
    const entry: PluginItem = {
      id: item.id,
      name: item.name,
      site: item.site,
      lang: item.lang,
      version: plugin.version || item.version,
      url: item.url,
      iconUrl: item.iconUrl,
      customJS: item.customJS,
      customCSS: item.customCSS,
      hasSettings: item.hasSettings,
    };
    this.setInstalled([
      ...this.getInstalled().filter(p => p.id !== item.id),
      entry,
    ]);
    return { ...entry, hasFilters: !!plugin.filters };
  }

  uninstall(id: string) {
    this.plugins.delete(id);
    removePluginKeys(id);
    rmSync(join(this.dir, id), { recursive: true, force: true });
    this.setInstalled(this.getInstalled().filter(p => p.id !== id));
  }

  // ---------- repositories ----------
  async fetchRepositories(
    urls: string[],
  ): Promise<{ plugins: PluginItem[]; failed: string[] }> {
    const results = await Promise.allSettled(
      urls.map(async url => {
        const res = await fetchApi(url);
        if (!res.ok) throw new Error(`${url} responded with ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data))
          throw new Error(`${url} did not return a plugin list`);
        return data as PluginItem[];
      }),
    );
    const byId = new Map<string, PluginItem>();
    const failed: string[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') r.value.forEach(p => byId.set(p.id, p));
      else failed.push(urls[i]);
    });
    return { plugins: [...byId.values()], failed };
  }

  /** Absolute URL of a novel or chapter path, for opening in the browser. */
  resolveUrl(id: string, path: string, isNovel = true): string {
    const p = this.get(id);
    if (p.resolveUrl) return p.resolveUrl(path, isNovel);
    return isUrlAbsolute(path) ? path : new URL(path, p.site).toString();
  }
}
