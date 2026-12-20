<p align="center">
  <img src="./.github/readme-images/icon_new.png" align="center" width="128" />
</p>

<h1 align="center">LNReader Sync</h1>

<p align="center">
  An <b>unofficial fork</b> of <a href="https://github.com/lnreader/lnreader">LNReader</a> that keeps your
  library in sync between Android and a Windows PC app.
</p>

<div align="center">
  <a href="https://github.com/EgianCeazar/lnreader-sync/releases/latest">
    <img alt="Latest release" src="https://img.shields.io/github/v/release/EgianCeazar/lnreader-sync?label=release&labelColor=27303D&color=0d7377&style=flat">
  </a>
  <a href="https://github.com/EgianCeazar/lnreader-sync/releases">
    <img alt="Downloads" src="https://img.shields.io/github/downloads/EgianCeazar/lnreader-sync/total?label=downloads&labelColor=27303D&color=0D1117&logo=github&logoColor=FFFFFF&style=flat">
  </a>
  <a href="./LICENSE">
    <img alt="License" src="https://img.shields.io/github/license/EgianCeazar/lnreader-sync?labelColor=27303D&color=1a73e8&style=flat">
  </a>
  <img alt="Unofficial fork" src="https://img.shields.io/badge/unofficial-fork-orange?labelColor=27303D&style=flat">
</div>

<br />

<!-- prettier-ignore -->
> [!IMPORTANT]
> **This is a fork, not the official LNReader.** It is not made, endorsed or
> supported by the LNReader team, and is not affiliated with them. Please don't
> report problems with this fork to the LNReader project; open an issue
> [here](../../issues) instead. For the official app, go to
> [lnreader.app](https://lnreader.app) or
> [lnreader/lnreader](https://github.com/lnreader/lnreader).

## What this fork adds

LNReader is a free and open-source light novel reader for Android. This fork
adds **automatic two-way sync** and a **Windows PC app** (in
[`desktop/`](desktop/)), so you can read on your phone and pick up where you
left off on your PC, and the other way round.

Everything syncs through a hidden app folder in **your own Google Drive**.
Nothing goes to any other server, and the app can't see the rest of your
Drive.

- **Library, categories and extensions** stay the same on every device
- **Read chapters, reading progress and bookmarks** follow you between devices
  within seconds while the apps are open
- **Reading time** adds up across devices
- **Any number of devices:** sync two phones and a PC with the same Google
  account

## Download

<p align="center">
  <a href="https://github.com/EgianCeazar/lnreader-sync/releases/latest">
    <img alt="Download" src="https://img.shields.io/badge/Download-latest%20release-0d7377?style=for-the-badge&logo=github">
  </a>
</p>

| Platform | File                                   | Notes                                                                                 |
| -------- | -------------------------------------- | ------------------------------------------------------------------------------------- |
| Android  | `LNReader-Sync-arm64.apk`              | Android 7.0 or higher. Installs **next to** the official LNReader as "LNReader Sync". |
| Windows  | `LNReader-Desktop-Setup-<version>.exe` | 64-bit Windows. Updates itself after the first install.                               |
| Linux    | `LNReader-Desktop-<version>.AppImage`  | 64-bit, any distro: `chmod +x` and run. Updates itself.                               |
| Linux    | `LNReader-Desktop-<version>.deb`       | Debian, Ubuntu, Mint: `sudo apt install ./<file>.deb`. Updates via a new download.    |
| Linux    | `LNReader-Desktop-<version>.rpm`       | Fedora, openSUSE: `sudo dnf install ./<file>.rpm`. Updates via a new download.        |

The Windows installer isn't code-signed. If Windows shows "Windows protected
your PC", click **More info** → **Run anyway**.

On Linux, the AppImage needs FUSE 2. If it won't start, install `libfuse2`
(Debian/Ubuntu) or `fuse2` (Arch), or run it with `--appimage-extract-and-run`.
The `.deb` and `.rpm` don't need it.

## Getting started

1. Install the app on your phone and on your PC.
2. Open it and tap **Sign in with Google** when asked. Or turn it on later:
   - **Phone:** Settings → Backup → Turn on sync
   - **PC:** Settings → Sync & backup
3. Use the **same Google account** on every device. That's it: your library
   and reading state sync from then on.

## Features

### Phone

- **Reading stats:** today, last 7 and 30 days, all time, your reading streak
  and a 30-day chart (More → Statistics → Reading time)
- **Time read and time left** on each novel's page
- **Reader timer** in the footer: this session and today's total
- **Sync controls:** status icon in the Library, Wi-Fi-only sync and a
  data-used-this-month counter
- **Download ahead** while reading, optionally only on Wi-Fi
- **Continue reading** from the app icon (long-press)
- **Check for updates** from More → About

### PC app

- Library, browse, updates, history, downloads and a full reader: page or
  scroll mode, read aloud, auto-scroll, custom CSS and keyboard shortcuts
- The same themes and look as the phone, with a customisable layout
- **Continue from your phone:** jump straight to the chapter you reached there
- **Reading stats**, like on the phone
- Extensions run in a **sandbox**, with alerts when they have updates
- **Automatic weekly backups**, in the same format as the phone's
- **Updates itself** in the background

Theme and reader settings stay on each device; they aren't synced.

## Screenshots

<p align="center">
  <img src="./.github/readme-images/desktop-stats.png" alt="The PC app's Statistics page" width="800" />
  <br />
  <em>The PC app (sample data)</em>
</p>

<p align="center">
  <img src="./.github/readme-images/screenshots.png" alt="The Android app" />
  <br />
  <em>The Android app looks and works like LNReader (screenshots from the LNReader project)</em>
</p>

## Extensions

Like LNReader, this app doesn't host or provide any content, and isn't
affiliated with the sites its extensions read from. Extensions come from the
[LNReader plugin repository](https://github.com/lnreader/lnreader-plugins).

## Privacy

Sync uses only the hidden app folder Google Drive gives each app. See the
[privacy policy](PRIVACY.md).

## Building

- **Android app:** [BUILD_ANDROID.md](BUILD_ANDROID.md)
- **PC app:** [desktop/README.md](desktop/README.md)
- **Google sign-in setup** (for your own build): [GOOGLE_SETUP.md](GOOGLE_SETUP.md)
- **Working on the shared code:** [CONTRIBUTING.md](CONTRIBUTING.md) (from
  LNReader)

## Credits and license

LNReader Sync is built on [LNReader](https://github.com/lnreader/lnreader) by
Rajarshee Chatterjee and the LNReader contributors, and keeps its
[MIT license](LICENSE). All credit for the reader itself goes to them; the
sync and the PC app are this fork's additions.
