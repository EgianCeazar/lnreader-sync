// Google Drive transport — shared by Desktop and the Android fork.
// Files live in the hidden "appDataFolder" (scope drive.appdata): only this
// app's Google Cloud project can see them, and they don't clutter Drive.
// Both apps must use OAuth clients from the SAME Google Cloud project.
import type { RemoteFile, SyncTransport } from './engine';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

/** Rough size of HTTP headers per request and response (not measured). */
const HEADER_BYTES = 500;

/** Bytes one request sent and received, headers estimated. */
export type TrafficListener = (sent: number, received: number) => void;

export class DriveTransport implements SyncTransport {
  /**
   * getAccessToken must return a valid OAuth access token with DRIVE_SCOPE.
   * onTraffic, if given, hears the approximate size of every request.
   */
  constructor(
    private getAccessToken: () => Promise<string>,
    private onTraffic?: TrafficListener,
  ) {}

  /** Makes a request and returns the response body. */
  private async request(url: string, init: RequestInit = {}): Promise<string> {
    const token = await this.getAccessToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
      },
    });
    const body = await res.text().catch(() => '');
    this.onTraffic?.(
      HEADER_BYTES +
        url.length +
        (typeof init.body === 'string' ? utf8Length(init.body) : 0),
      HEADER_BYTES + utf8Length(body),
    );
    if (!res.ok) {
      throw new Error(`Google Drive ${res.status}: ${body.slice(0, 300)}`);
    }
    return body;
  }

  async list(): Promise<RemoteFile[]> {
    const files: RemoteFile[] = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        q: "name contains 'lnrsync-v1-' and trashed = false",
        fields: 'nextPageToken, files(id, name)',
        pageSize: '1000',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const data = JSON.parse(await this.request(`${API}/files?${params}`)) as {
        files: RemoteFile[];
        nextPageToken?: string;
      };
      files.push(...data.files);
      pageToken = data.nextPageToken ?? '';
    } while (pageToken);
    return files;
  }

  async read(file: RemoteFile): Promise<string> {
    return this.request(
      `${API}/files/${encodeURIComponent(file.id)}?alt=media`,
    );
  }

  async write(name: string, content: string): Promise<void> {
    const boundary = 'lnrsync' + Math.random().toString(36).slice(2);
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: ['appDataFolder'] }) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
      content +
      `\r\n--${boundary}--`;
    await this.request(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }

  async remove(file: RemoteFile): Promise<void> {
    try {
      await this.request(`${API}/files/${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
      });
    } catch (e) {
      // Already gone (another sync of this device removed it): fine.
      if (!String(e).includes(' 404')) throw e;
    }
  }

  /** Position in Drive's change feed; null until the first full sync. */
  private changeToken: string | null = null;

  /**
   * One small request to Drive's change feed instead of listing every
   * file. The first call answers true and remembers where the feed is.
   */
  async hasChanges(ownDevice: string): Promise<boolean> {
    if (!this.changeToken) {
      const start = JSON.parse(
        await this.request(
          `${API}/changes/startPageToken?${new URLSearchParams({
            spaces: 'appDataFolder',
          })}`,
        ),
      ) as { startPageToken: string };
      this.changeToken = start.startPageToken;
      return true;
    }
    let changed = false;
    let token: string | undefined = this.changeToken;
    while (token) {
      const params = new URLSearchParams({
        pageToken: token,
        spaces: 'appDataFolder',
        fields:
          'nextPageToken, newStartPageToken, changes(removed, file(name))',
        pageSize: '1000',
      });
      const data = JSON.parse(
        await this.request(`${API}/changes?${params}`),
      ) as {
        nextPageToken?: string;
        newStartPageToken?: string;
        changes: { removed?: boolean; file?: { name: string } }[];
      };
      for (const c of data.changes) {
        const name = c.file?.name ?? '';
        // Deleted files (compaction) and our own uploads need no pull.
        if (
          !c.removed &&
          name.startsWith('lnrsync-v1-') &&
          !name.startsWith(`lnrsync-v1-${ownDevice}-`)
        ) {
          changed = true;
        }
      }
      if (data.newStartPageToken) this.changeToken = data.newStartPageToken;
      token = data.nextPageToken;
    }
    return changed;
  }

  /** Removes every sync file (used by "reset sync data"). */
  async deleteAll(): Promise<number> {
    const files = await this.list();
    for (const f of files) await this.remove(f);
    return files.length;
  }
}

/** UTF-8 size of a string, without TextEncoder (not in every runtime). */
function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      n += 1;
    } else if (c < 0x800) {
      n += 2;
    } else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else {
      n += 3;
    }
  }
  return n;
}
