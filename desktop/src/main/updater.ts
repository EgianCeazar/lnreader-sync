// Updates the installed app from the GitHub releases (latest.yml published
// next to the installer). Downloads in the background; the new version is
// installed when the app quits, or straight away with "Restart now".
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from '@shared/types';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 20 * 1000;

// The latest release has no file for this platform yet (e.g. Linux before its
// packages were attached): that means "nothing to update to", not a failure.
const noFileForPlatform = (e: unknown) =>
  (e as { code?: string })?.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND';

export class Updater {
  private state: UpdateState = app.isPackaged
    ? { status: 'idle' }
    : { status: 'unsupported' };
  private timer: NodeJS.Timeout | null = null;

  constructor(private onChange: (s: UpdateState) => void) {
    if (!app.isPackaged) return;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = {
      info: () => {},
      debug: () => {},
      warn: (m: unknown) => console.warn('updater:', m),
      error: (m: unknown) => {
        // The logger gets text, not the error, so the code can't be checked here.
        if (!String(m).includes('in the latest release artifacts'))
          console.error('updater:', m);
      },
    };
    autoUpdater.on('checking-for-update', () =>
      this.set({ status: 'checking' }),
    );
    autoUpdater.on('update-not-available', () => this.set({ status: 'none' }));
    autoUpdater.on('update-available', i =>
      this.set({ status: 'downloading', version: i.version, percent: 0 }),
    );
    autoUpdater.on('download-progress', p =>
      this.set({ ...this.state, status: 'downloading', percent: p.percent }),
    );
    autoUpdater.on('update-downloaded', i =>
      this.set({ status: 'ready', version: i.version }),
    );
    autoUpdater.on('error', e =>
      noFileForPlatform(e)
        ? this.set({ status: 'none' })
        : this.set({ status: 'error', error: e?.message ?? String(e) }),
    );
  }

  get current() {
    return this.state;
  }

  private set(s: UpdateState) {
    // A finished download stays ready even if a later check fails.
    if (this.state.status === 'ready' && s.status !== 'ready') return;
    this.state = s;
    this.onChange(s);
  }

  /** Checks now; resolves once the check (not the download) is done. */
  async check(): Promise<UpdateState> {
    if (!app.isPackaged || this.state.status === 'ready') return this.state;
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      this.set(
        noFileForPlatform(e)
          ? { status: 'none' }
          : {
              status: 'error',
              error: e instanceof Error ? e.message : String(e),
            },
      );
    }
    return this.state;
  }

  /** Background checks: soon after launch, then every few hours. */
  setAutomatic(on: boolean) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!on || !app.isPackaged) return;
    setTimeout(() => this.check(), FIRST_CHECK_MS);
    this.timer = setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  install() {
    if (this.state.status === 'ready') autoUpdater.quitAndInstall(true, true);
  }
}
