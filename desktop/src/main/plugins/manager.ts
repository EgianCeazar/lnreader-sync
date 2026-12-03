// Installs LNReader plugins (from lnreader-plugins or any compatible
// repository) and runs them in the sandboxed plugin page (see host.ts):
// plugins are third-party code and never get Node.js access here.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { InstalledPlugin, NovelItem, PluginItem } from '@shared/types';
import { isSafePluginId, type PluginMeta } from '@shared/pluginHost';
import { fetchApi, getUserAgent, downloadToBuffer } from './fetch';
import { removePluginKeys } from './storage';
import { PluginHost } from './host';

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

/** A loaded plugin. Methods run inside the sandbox. */
export interface Plugin extends PluginMeta {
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

const assertSafeId = (id: string) => {
  if (!isSafePluginId(id)) throw new Error(`Invalid plugin id "${id}"`);
};

export class PluginManager {
  private plugins = new Map<string, Plugin>();
  private loading = new Map<string, Promise<Plugin>>();
  private registryFile: string;
  constructor(
    private dir: string,
    readonly host: PluginHost = new PluginHost(),
  ) {
    mkdirSync(dir, { recursive: true });
    this.registryFile = join(dir, 'installed.json');
    // The sandbox page was replaced (crash or hang): load again on demand.
    this.host.onReset = () => {
      this.plugins.clear();
      this.loading.clear();
    };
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
  private async init(pluginId: string, code: string): Promise<Plugin> {
    const meta = await this.host.load(pluginId, code);
    const imageRequestInit = meta.imageRequestInit ?? {};
    imageRequestInit.headers ??= {};
    const hasUA = Object.keys(imageRequestInit.headers).some(
      h => h.toLowerCase() === 'user-agent',
    );
    if (!hasUA) imageRequestInit.headers['User-Agent'] = getUserAgent();
    const call =
      <T>(
        method:
          | 'popularNovels'
          | 'parseNovel'
          | 'parsePage'
          | 'parseChapter'
          | 'searchNovels',
      ) =>
      (...args: unknown[]) =>
        this.host.call<T>(pluginId, method, args);
    return {
      ...meta,
      imageRequestInit,
      popularNovels: call('popularNovels'),
      parseNovel: call('parseNovel'),
      parsePage: meta.hasParsePage ? call('parsePage') : undefined,
      parseChapter: call('parseChapter'),
      searchNovels: call('searchNovels'),
    } as Plugin;
  }

  /** Loads installed plugins in the background so their info is at hand. */
  loadAll() {
    for (const item of this.getInstalled()) {
      this.get(item.id).catch(e =>
        console.error('Could not load plugin', item.id, e),
      );
    }
  }

  /** The loaded plugin; loads it into the sandbox first if needed. */
  get(id: string): Promise<Plugin> {
    const cached = this.plugins.get(id);
    if (cached && this.host.isLoaded(id)) return Promise.resolve(cached);
    let pending = this.loading.get(id);
    if (!pending) {
      pending = (async () => {
        assertSafeId(id);
        const file = join(this.dir, id, 'index.js');
        if (!existsSync(file))
          throw new Error(`Plugin "${id}" is not installed`);
        const plugin = await this.init(id, readFileSync(file, 'utf8'));
        this.plugins.set(id, plugin);
        return plugin;
      })().finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  /** Already-loaded plugin info, without waiting (may be undefined). */
  peek(id: string): Plugin | undefined {
    return this.plugins.get(id);
  }

  isInstalled(id: string) {
    return this.getInstalled().some(p => p.id === id);
  }

  getCustomCSS(id: string): string | null {
    if (!isSafePluginId(id)) return null;
    const file = join(this.dir, id, 'custom.css');
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  }

  // ---------- install / uninstall ----------
  async install(item: PluginItem): Promise<InstalledPlugin> {
    assertSafeId(item.id);
    if (!/^https?:\/\//i.test(item.url ?? ''))
      throw new Error(`Plugin ${item.id} has no valid download address`);
    const res = await fetchApi(item.url, {
      headers: { pragma: 'no-cache', 'cache-control': 'no-cache' },
    });
    if (!res.ok)
      throw new Error(`Download failed (${res.status}) for ${item.url}`);
    const code = await res.text();
    this.host.unload(item.id);
    const plugin = await this.init(item.id, code);
    const pluginDir = join(this.dir, item.id);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(join(pluginDir, 'index.js'), code);
    for (const [url, name] of [
      [item.customJS, 'custom.js'],
      [item.customCSS, 'custom.css'],
    ] as const) {
      const target = join(pluginDir, name);
      if (url && /^https?:\/\//i.test(url))
        writeFileSync(target, await downloadToBuffer(url));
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
    assertSafeId(id);
    this.plugins.delete(id);
    this.host.unload(id);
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
  async resolveUrl(id: string, path: string, isNovel = true): Promise<string> {
    const p = await this.get(id);
    if (p.hasResolveUrl)
      return this.host.call<string>(id, 'resolveUrl', [path, isNovel]);
    return isUrlAbsolute(path) ? path : new URL(path, p.site).toString();
  }
}
