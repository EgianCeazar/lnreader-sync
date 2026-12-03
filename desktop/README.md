# LNReader Desktop

A Windows/desktop companion for [LNReader](https://github.com/lnreader/lnreader).
It runs the same source plugins (from `lnreader-plugins`), uses the same
database layout, and reads/writes LNReader's backup `.zip` files.

## Run

```powershell
npm install
npm run dev      # development, with hot reload
npm run build    # production build into out/
npm start        # run the production build
npm test         # core checks (database, a real plugin, backup round trip; needs internet)
npm run dist     # Windows installer into dist/ (electron-builder)
```

Data lives in `%APPDATA%\lnreader-desktop\`:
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
src/preload/         exposes window.api to the UI
src/renderer/        React UI (library, history, browse, novel, reader, settings)
src/shared/types.ts  the Api contract between UI and main process
tests/               core.test.ts, run with npm test
```

## Notes

- Plugins are run the same way the Android app runs them (as trusted code). Only install
  repositories you trust.
- Cloudflare / captcha: use _Open in browser_ on the source, pass the check, close the window, retry.
  The browser window shares cookies with plugin requests.
