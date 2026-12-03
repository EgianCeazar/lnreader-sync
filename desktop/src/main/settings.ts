// App settings, kept in settings.json in the app data folder (per device).
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AppSettings, withDefaults } from '@shared/settings';

export class SettingsStore {
  private data: AppSettings;
  private listeners: ((s: AppSettings, patch: Partial<AppSettings>) => void)[] =
    [];

  constructor(private file: string) {
    let saved: Partial<AppSettings> | null = null;
    try {
      if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // unreadable file: start from the defaults
    }
    this.data = withDefaults(saved);
  }

  get(): AppSettings {
    return this.data;
  }

  set(patch: Partial<AppSettings>): AppSettings {
    const next = withDefaults({
      ...this.data,
      ...patch,
      reader: { ...this.data.reader, ...(patch.reader ?? {}) },
    });
    this.data = next;
    // Write to a temp file first so a crash can't leave half a file.
    writeFileSync(this.file + '.tmp', JSON.stringify(next, null, 2));
    renameSync(this.file + '.tmp', this.file);
    for (const l of this.listeners) l(next, patch);
    return next;
  }

  onChange(l: (s: AppSettings, patch: Partial<AppSettings>) => void) {
    this.listeners.push(l);
  }
}
