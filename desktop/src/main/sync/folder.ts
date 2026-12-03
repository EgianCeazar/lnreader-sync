// Sync through a plain folder (Syncthing, OneDrive, a USB stick...). Also
// used by the tests to simulate two devices.
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { RemoteFile, SyncTransport } from '../../sync/engine';

export class FolderTransport implements SyncTransport {
  private seen: Set<string> | null = null;

  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  async list(): Promise<RemoteFile[]> {
    return readdirSync(this.dir)
      .filter(n => n.startsWith('lnrsync-v1-') && n.endsWith('.json'))
      .map(name => ({ id: name, name }));
  }
  async read(file: RemoteFile): Promise<string> {
    return readFileSync(join(this.dir, file.id), 'utf8');
  }
  async write(name: string, content: string): Promise<void> {
    // Write then rename, so other devices never see a half-written file.
    const tmp = join(this.dir, `.${name}.tmp`);
    writeFileSync(tmp, content);
    renameSync(tmp, join(this.dir, name));
  }
  async remove(file: RemoteFile): Promise<void> {
    rmSync(join(this.dir, file.id), { force: true });
  }
  /** Listing a local folder is cheap: compare names with the last check. */
  async hasChanges(ownDevice: string): Promise<boolean> {
    const names = (await this.list())
      .map(f => f.name)
      .filter(n => !n.startsWith(`lnrsync-v1-${ownDevice}-`));
    const first = this.seen === null;
    const changed = first || names.some(n => !this.seen!.has(n));
    this.seen = new Set(names);
    return changed;
  }
}
