// Key-value store backing `@libs/storage` for plugins. LNReader uses MMKV on
// Android; here it's one JSON file, written after each change.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PLUGIN_STORAGE = '_DB_';
export const WEBVIEW_LOCAL_STORAGE = '_LocalStorage';
export const WEBVIEW_SESSION_STORAGE = '_SessionStorage';

class KvFile {
  private data: Record<string, string> = {};
  private file = '';

  open(file: string) {
    this.file = file;
    if (existsSync(file)) {
      try {
        this.data = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        this.data = {};
      }
    }
  }
  private save() {
    if (this.file) writeFileSync(this.file, JSON.stringify(this.data));
  }
  getString(key: string): string | undefined {
    return this.data[key];
  }
  set(key: string, value: string) {
    this.data[key] = value;
    this.save();
  }
  remove(key: string) {
    delete this.data[key];
    this.save();
  }
  getAllKeys() {
    return Object.keys(this.data);
  }
}

export const store = new KvFile();

interface StoredItem {
  created: Date;
  value: unknown;
  expires?: number;
}

export class Storage {
  #id: string;
  constructor(pluginId: string) {
    this.#id = pluginId;
  }
  set(key: string, value: unknown, expires?: Date | number) {
    const item: StoredItem = {
      created: new Date(),
      value,
      expires: expires instanceof Date ? expires.getTime() : expires,
    };
    store.set(this.#id + PLUGIN_STORAGE + key, JSON.stringify(item));
  }
  get(key: string, raw?: boolean) {
    const s = store.getString(this.#id + PLUGIN_STORAGE + key);
    if (!s) return undefined;
    const item: StoredItem = JSON.parse(s);
    if (item.expires && Date.now() > item.expires) {
      this.delete(key);
      return undefined;
    }
    return raw ? item : item.value;
  }
  delete(key: string) {
    store.remove(this.#id + PLUGIN_STORAGE + key);
  }
  clearAll() {
    this.getAllKeys().forEach(k => this.delete(k));
  }
  getAllKeys() {
    const prefix = this.#id + PLUGIN_STORAGE;
    return store
      .getAllKeys()
      .filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length));
  }
}

export class LocalStorage {
  #id: string;
  constructor(pluginId: string) {
    this.#id = pluginId;
  }
  get() {
    const d = store.getString(this.#id + WEBVIEW_LOCAL_STORAGE);
    return d ? JSON.parse(d) : undefined;
  }
}

export class SessionStorage {
  #id: string;
  constructor(pluginId: string) {
    this.#id = pluginId;
  }
  get() {
    const d = store.getString(this.#id + WEBVIEW_SESSION_STORAGE);
    return d ? JSON.parse(d) : undefined;
  }
}

export function removePluginKeys(pluginId: string) {
  store.getAllKeys().forEach(k => {
    if (k.startsWith(pluginId)) store.remove(k);
  });
}
