# LNReader Desktop

A Windows/desktop companion for [LNReader](https://github.com/lnreader/lnreader).
It runs the same source plugins (from `lnreader-plugins`), uses the same
database layout, and reads/writes LNReader's backup `.zip` files.

## What's in it

- The same screens as the phone: Library, Updates, History, Browse and More
  (Downloaded only, Incognito, Task queue, Downloads, Categories, Statistics).
- The phone's themes (Default, Midnight Dusk, Lavender, Catppuccin…) in light,
  dark or pure black, plus the same Material Design icons.
- A layout you can change: tab bar on the left, right, top or bottom; labels,
  icons only or expand-on-hover; reorder or hide tabs, pick the start tab,
  density and interface size (Settings → Layout has presets).
- Reader: fonts, sizes, colours, scroll or page mode, auto-scroll, read aloud,
  fullscreen, custom CSS.
- Keyboard shortcuts for everything (Settings → Keyboard shortcuts), and
  right-click menus on novels and chapters.
- Two-way sync with the Android app through your Google Drive (changes arrive
  within a few seconds while both apps are open).

Theme and reader settings stay on each device; they aren't synced.

## Run

```powershell
npm install
npm run dev      # development, with hot reload
npm run build    # production build into out/
npm start        # run the production build
npm test         # core checks (database, a real plugin, backup round trip; needs internet)
npm run dist     # Windows installer into dist/ (electron-builder)
npm run dist:linux  # AppImage, deb and rpm into dist/ (the rpm needs `rpmbuild`)
```

Data lives in `%APPDATA%\lnreader-desktop\` on Windows and `~/.local/share/lnreader-desktop/` on Linux:
`lnreader.db` (SQLite), `plugins\`, `novels\` (downloaded chapters), `plugin-storage.json`.

## Moving your library between phone and PC (phase 1)

- **Phone → PC:** in LNReader on Android, create a backup (More → Backup and restore → Create backup),
  copy the `.zip` to the PC, then use Settings → _Import backup from phone_. Importing merges:
  chapters you already read here stay read, and progress only moves forward. The plugins you had
  on the phone are installed automatically.
- **PC → phone:** Settings → _Export backup for phone_, copy the `.zip` to the phone, and restore it in LNReader.
  Android's restore **replaces** each novel's chapter list, so import the phone's newest backup on the
  PC first, then export.

Automatic two-way sync now runs through a hidden app folder in your Google Drive: see `../README.md` and `../GOOGLE_SETUP.md`.

## Layout

```
src/main/            Electron main process (Node)
  db.ts              SQLite schema + queries (mirrors LNReader's tables)
  library.ts         fetch novels/chapters through plugins, chapter cache, HTML sanitising
  backup.ts          LNReader backup import/export (format 2)
  plugins/           plugin runtime: loader, @libs/fetch, @libs/storage, webview helpers
  sync/              Google Drive sync
  settings.ts        settings.json store
  tasks.ts           task queue (library updates, downloads)
src/preload/         exposes window.api to the UI
src/renderer/        React UI
  App.tsx            shell, tab bar, navigation, global shortcuts
  pages/             one file per screen
  themes.ts          the phone's Material 3 themes
  icons.tsx          Material Design Icons (@mdi/js)
src/shared/          types.ts (the Api contract) and settings.ts (settings + defaults)
tests/               core.test.ts, run with npm test
```

## Notes

- Plugins are run the same way the Android app runs them (as trusted code). Only install
  repositories you trust.
- Cloudflare / captcha: use _Open in browser_ on the source, pass the check, close the window, retry.
  The browser window shares cookies with plugin requests.
