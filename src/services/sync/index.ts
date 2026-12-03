// Sync with LNReader Desktop (and other devices) through the Google Drive
// app folder. See engine.ts for the data model.
//
// When sync runs:
//  * the app comes to the front: quick check (one tiny Drive request)
//  * every 10 seconds while the app is open: quick check
//  * a few seconds after a library change, read/unread, bookmark or category
//    change (found by a local check every 3 s; no network until there is one)
//  * a few seconds after a chapter is finished or the reader is closed
//  * reading progress while reading: at most once a minute
//  * when the app goes to the background
import { Alert, AppState, type AppStateStatus } from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { useEffect, useState } from 'react';
import { SyncEngine, type SyncResult } from './engine';
import { DriveTransport, DRIVE_SCOPE } from './drive';
import { AndroidStore } from './androidStore';

export { DRIVE_SCOPE as SYNC_DRIVE_SCOPE };

const QUICK_MS = 10 * 1000;
const LOCAL_MS = 3 * 1000;
const PROGRESS_MS = 60 * 1000;
const SOON_MS = 2 * 1000;

export const syncStore = new AndroidStore();
const engine = new SyncEngine(syncStore, 'LNReader Android');
const transport = new DriveTransport(async () => {
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
});

export interface SyncStatus {
  enabled: boolean;
  lastSync: string | null;
  lastError: string | null;
  pending: number;
  email: string | null;
  /** A sync is running right now. */
  syncing: boolean;
}

let lastError: string | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());
/** Subscribe to status changes (for the settings screen). */
export const onSyncStatusChange = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Listeners called when remote changes were applied (screens may refresh). */
const appliedListeners = new Set<() => void>();
export const onRemoteChangesApplied = (l: () => void) => {
  appliedListeners.add(l);
  return () => appliedListeners.delete(l);
};

export const isSyncEnabled = async () =>
  (await syncStore.getMeta('enabled')) === '1';

export async function getSyncStatus(): Promise<SyncStatus> {
  return {
    enabled: await isSyncEnabled(),
    lastSync: await syncStore.getMeta('lastSync'),
    lastError,
    pending: (await syncStore.outboxSize()) + (await dirtyCount()),
    email: GoogleSignin.getCurrentUser()?.user.email ?? null,
    syncing: running !== null,
  };
}

const countDirty = async (where = '') => {
  const { db } = await import('@database/db');
  return (
    ((await db.execute(`SELECT COUNT(*) AS n FROM SyncDirty ${where}`))
      .rows?.[0]?.n as number) ?? 0
  );
};
const dirtyCount = () => countDirty();
/** Unsent changes that should reach the other devices right away. */
const urgentDirtyCount = () =>
  countDirty("WHERE fields NOT IN ('progress', 'readTime')");

let configured = false;
const configure = () => {
  if (!configured) GoogleSignin.configure({ scopes: [DRIVE_SCOPE] });
  configured = true;
};

/**
 * Signs in to Google (if needed) with access to the app's Drive folder.
 * Returns the account email.
 */
export async function signInForSync(): Promise<string> {
  configure();
  await GoogleSignin.hasPlayServices();
  let user = GoogleSignin.getCurrentUser();
  if (!user) {
    const res = await GoogleSignin.signIn();
    if (res.type !== 'success') throw new Error('Sign-in cancelled');
    user = res.data;
  }
  if (!user.scopes.includes(DRIVE_SCOPE)) {
    const granted = await GoogleSignin.addScopes({ scopes: [DRIVE_SCOPE] });
    if (
      !granted ||
      granted.type !== 'success' ||
      !granted.data.scopes.includes(DRIVE_SCOPE)
    ) {
      throw new Error('Google Drive app-folder access is needed for sync.');
    }
    user = granted.data;
  }
  return user.user.email;
}

export async function enableSync(): Promise<SyncResult> {
  await signInForSync();
  await syncStore.setMeta('promptDismissed', '1');
  if (!(await isSyncEnabled())) {
    await syncStore.setMeta('enabled', '1');
    await syncStore.seed(engine);
  }
  startAutoSync();
  return syncNow();
}

export async function disableSync() {
  await syncStore.setMeta('enabled', null);
  stopAutoSync();
  notify();
}

let running: Promise<SyncResult> | null = null;
let lastSent = 0;

function run(quick: boolean): Promise<SyncResult> {
  if (!running) {
    running = (async () => {
      try {
        // Quick checks leave scroll progress for the next full sync, so
        // reading doesn't upload every few seconds.
        if (!quick || (await urgentDirtyCount()) > 0) {
          await syncStore.drainDirty(engine);
          lastSent = Date.now();
        }
        const result = quick
          ? await engine.quickSync(transport)
          : await engine.sync(transport);
        if (!result.skipped) {
          await syncStore.setMeta('lastSync', new Date().toISOString());
        }
        lastError = null;
        if (result.appliedFields > 0) appliedListeners.forEach(l => l());
        return result;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        throw e;
      } finally {
        running = null;
        notify();
      }
    })();
    notify();
  }
  return running;
}

export const syncNow = () => run(false);

let active = false;
let soonTimer: ReturnType<typeof setTimeout> | null = null;

/** A chapter was finished or the reader closed: send progress shortly. */
export function requestSyncSoon() {
  if (!active) return;
  if (soonTimer) clearTimeout(soonTimer);
  soonTimer = setTimeout(() => {
    soonTimer = null;
    run(false).catch(() => {});
  }, SOON_MS);
}

let timer: ReturnType<typeof setInterval> | null = null;
let localTimer: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove(): void } | null = null;

function startAutoSync() {
  stopAutoSync();
  active = true;
  const quick = () => run(true).catch(() => {});
  timer = setInterval(() => {
    if (AppState.currentState === 'active') quick();
  }, QUICK_MS);
  localTimer = setInterval(async () => {
    if (running || AppState.currentState !== 'active') return;
    try {
      if ((await urgentDirtyCount()) > 0) {
        run(false).catch(() => {});
      } else if (
        Date.now() - lastSent > PROGRESS_MS &&
        (await dirtyCount()) > 0
      ) {
        run(false).catch(() => {});
      }
    } catch {
      // database busy: try again on the next tick
    }
  }, LOCAL_MS);
  appStateSub = AppState.addEventListener('change', (s: AppStateStatus) => {
    if (s === 'active') quick();
    // Leaving the app: send everything that was read.
    if (s === 'background') run(false).catch(() => {});
  });
  run(false).catch(() => {});
}

function stopAutoSync() {
  active = false;
  if (timer) clearInterval(timer);
  if (localTimer) clearInterval(localTimer);
  if (soonTimer) clearTimeout(soonTimer);
  appStateSub?.remove();
  timer = localTimer = soonTimer = null;
  appStateSub = null;
}

/** First launch: offer sync once, with a plain system dialog. */
async function maybePrompt() {
  if ((await syncStore.getMeta('promptDismissed')) === '1') return;
  Alert.alert(
    'Sync with your other devices?',
    'Sign in with Google to keep your library, read chapters, reading progress, bookmarks and extensions the same on this phone and LNReader on your PC. Data stays in a hidden app folder in your own Google Drive.',
    [
      {
        text: 'Not now',
        style: 'cancel',
        onPress: () => {
          syncStore.setMeta('promptDismissed', '1').catch(() => {});
        },
      },
      {
        text: 'Sign in with Google',
        onPress: () => {
          enableSync().catch(e => {
            Alert.alert(
              'Sync not turned on',
              e instanceof Error ? e.message : String(e),
            );
          });
        },
      },
    ],
  );
}

/** Mounted once in App.tsx after the database is ready. */
/** Live sync status, or null until loaded. */
export function useSyncStatus() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      getSyncStatus()
        .then(s => alive && setStatus(s))
        .catch(() => undefined);
    };
    refresh();
    const unsubscribe = onSyncStatusChange(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return status;
}

export function useDesktopSync(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    isSyncEnabled()
      .then(enabled => {
        if (cancelled) return;
        if (enabled) {
          configure();
          startAutoSync();
        } else {
          // Give the app a moment to finish opening first.
          setTimeout(() => {
            if (!cancelled) maybePrompt().catch(() => {});
          }, 1500);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stopAutoSync();
    };
  }, [ready]);
}
