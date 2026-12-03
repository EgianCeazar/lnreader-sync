/// <reference types="vite/client" />
// Owns the desktop sync configuration, schedule and status.
//
// When sync runs:
//  * the app window gets focus (you sit down at the PC): quick check
//  * every 10 seconds while the window has focus: quick check (one tiny request)
//  * ~2 s after a change (library, read state, extensions...) or leaving a chapter
//  * reading progress while reading: at most every 30 s
//  * every 15 minutes, and when the app closes
import { hostname } from 'node:os';
import type { SyncStatus } from '@shared/types';
import type { SyncResult, SyncTransport } from '../../sync/engine';
import { DriveTransport } from '../../sync/drive';
import type { Db } from '../db';
import { DesktopSync, type ItemAdapter } from './desktopSync';
import { FolderTransport } from './folder';
import { GoogleAuth, type OAuthClient } from './googleAuth';

const QUICK_MS = 10 * 1000;
const FULL_MS = 15 * 60 * 1000;
const CHANGE_DEBOUNCE_MS = 2 * 1000;
const PROGRESS_DEBOUNCE_MS = 30 * 1000;
const SOON_DEBOUNCE_MS = 2 * 1000;

/**
 * The OAuth client shipped with this build, if any. google-client.json is kept
 * out of git (copy google-client.example.json and fill it in); without it the
 * app asks for a pasted client in Settings → Sync.
 */
const clientFiles = import.meta.glob<{
  clientId?: string;
  clientSecret?: string;
}>('./google-client.json', {
  eager: true,
  import: 'default',
});
const builtIn = Object.values(clientFiles)[0] ?? {};
const BUILT_IN_CLIENT: OAuthClient | null =
  builtIn.clientId && builtIn.clientSecret
    ? { clientId: builtIn.clientId, clientSecret: builtIn.clientSecret }
    : null;

export class SyncManager {
  readonly sync: DesktopSync;
  readonly google: GoogleAuth;
  private quickTimer: NodeJS.Timeout | null = null;
  private fullTimer: NodeJS.Timeout | null = null;
  private debounce: NodeJS.Timeout | null = null;
  private lastError: string | null = null;
  private syncing = false;
  private cachedTransport: { key: string; transport: SyncTransport } | null =
    null;

  constructor(
    private db: Db,
    /** Called after remote changes were applied, so the UI can refresh. */
    private onApplied: (r: SyncResult) => void,
    items?: ItemAdapter,
    /** Whether an app window currently has focus. */
    private isFocused: () => boolean = () => true,
  ) {
    this.sync = new DesktopSync(db, `LNReader Desktop (${hostname()})`, items);
    const meta = {
      get: (k: string) => this.sync.store.getMeta(k),
      set: (k: string, v: string | null) => this.sync.store.setMeta(k, v),
    };
    this.google = new GoogleAuth(meta, () => this.oauthClient());
  }

  /** A client pasted in Settings wins over the built-in one. */
  private oauthClient(): OAuthClient | null {
    const clientId = this.sync.store.getMeta('googleClientId');
    const clientSecret = this.sync.store.getMeta('googleClientSecret');
    if (clientId && clientSecret) return { clientId, clientSecret };
    return BUILT_IN_CLIENT;
  }

  get mode(): 'drive' | 'folder' | null {
    return (
      (this.sync.store.getMeta('mode') as 'drive' | 'folder' | null) ?? null
    );
  }

  /** Reused between syncs so the Drive change-feed position is kept. */
  private transport(): SyncTransport {
    const folder = this.sync.store.getMeta('folder');
    const key = `${this.mode}:${folder}`;
    if (this.cachedTransport?.key === key)
      return this.cachedTransport.transport;
    let transport: SyncTransport;
    if (this.mode === 'folder') {
      if (!folder) throw new Error('No sync folder chosen.');
      transport = new FolderTransport(folder);
    } else if (this.mode === 'drive') {
      transport = new DriveTransport(() => this.google.getAccessToken());
    } else {
      throw new Error('Sync is off.');
    }
    this.cachedTransport = { key, transport };
    return transport;
  }

  status(): SyncStatus {
    const s = this.sync.status();
    return {
      ...s,
      mode: this.mode,
      folder: this.sync.store.getMeta('folder'),
      googleEmail: this.google.signedInAs,
      googleSignedIn: this.google.isSignedIn,
      googleClientId:
        this.sync.store.getMeta('googleClientId') ??
        BUILT_IN_CLIENT?.clientId ??
        null,
      builtInClient: !!BUILT_IN_CLIENT,
      promptDismissed: this.sync.store.getMeta('promptDismissed') === '1',
      lastError: this.lastError,
      syncing: this.syncing,
    };
  }

  setGoogleClient(clientId: string, clientSecret: string) {
    this.sync.store.setMeta('googleClientId', clientId.trim() || null);
    this.sync.store.setMeta('googleClientSecret', clientSecret.trim() || null);
  }

  /** One click: sign in (browser) if needed, then turn on Drive sync. */
  async connectGoogle(): Promise<SyncResult> {
    if (!this.google.isSignedIn) await this.google.signIn();
    return this.enable('drive');
  }

  dismissPrompt() {
    this.sync.store.setMeta('promptDismissed', '1');
  }

  async enable(mode: 'drive' | 'folder', folder?: string) {
    if (mode === 'drive' && !this.google.isSignedIn)
      throw new Error('Sign in to Google first.');
    if (mode === 'folder') {
      if (!folder) throw new Error('Choose a folder.');
      this.sync.store.setMeta('folder', folder);
    }
    this.sync.store.setMeta('mode', mode);
    this.sync.store.setMeta('promptDismissed', '1');
    await this.sync.enable();
    this.start();
    return this.syncNow();
  }

  disable() {
    this.sync.disable();
    this.sync.store.setMeta('mode', null);
    this.cachedTransport = null;
    this.stop();
  }

  private get active() {
    return this.sync.enabled && !!this.mode;
  }

  start() {
    if (!this.active) return;
    this.stop();
    this.quickTimer = setInterval(() => {
      if (this.isFocused()) this.quick();
    }, QUICK_MS);
    this.fullTimer = setInterval(() => this.syncNow().catch(() => {}), FULL_MS);
    this.syncNow().catch(() => {});
  }

  stop() {
    if (this.quickTimer) clearInterval(this.quickTimer);
    if (this.fullTimer) clearInterval(this.fullTimer);
    if (this.debounce) clearTimeout(this.debounce);
    this.quickTimer = this.fullTimer = this.debounce = null;
  }

  /** A window got focus: fetch what the other devices did. */
  focused() {
    if (this.active) this.quick();
  }

  /** Call after any recorded local change. */
  changed() {
    this.schedule(CHANGE_DEBOUNCE_MS);
  }

  /** Scroll progress changed: sent with the next sync, or within 30 s. */
  progressChanged() {
    if (!this.debounce) this.schedule(PROGRESS_DEBOUNCE_MS);
  }

  /** The reader was closed or the chapter changed: send progress now. */
  soon() {
    this.schedule(SOON_DEBOUNCE_MS);
  }

  private schedule(ms: number) {
    if (!this.active) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      this.syncNow().catch(() => {});
    }, ms);
  }

  private quick() {
    this.run(true).catch(() => {});
  }

  syncNow(): Promise<SyncResult> {
    return this.run(false);
  }

  private async run(quick: boolean): Promise<SyncResult> {
    this.syncing = true;
    try {
      const r = await this.sync.sync(this.transport(), quick);
      this.lastError = null;
      if (r.appliedFields > 0) this.onApplied(r);
      // Changes made while this sync ran missed it (a sync in progress is
      // shared, not repeated): send them now rather than at the next timer.
      if (this.sync.status().pending > 0 && !this.debounce)
        this.schedule(CHANGE_DEBOUNCE_MS);
      return r;
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      this.syncing = false;
    }
  }

  /** Last push before quitting; gives up after a few seconds. */
  async flush(timeoutMs = 6000) {
    if (!this.active || this.sync.status().pending === 0) return;
    await Promise.race([
      this.syncNow().catch(() => {}),
      new Promise(r => setTimeout(r, timeoutMs)),
    ]);
  }
}
