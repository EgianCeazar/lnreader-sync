> ## LNReader Sync (this fork)
>
> This fork adds **automatic two-way sync** between LNReader on Android and a
> **Windows PC app** (LNReader Desktop, in [`desktop/`](desktop/)). Everything
> syncs through a hidden app folder in **your own Google Drive**; nothing goes
> to any other server.
>
> **Download** the Android APK and the Windows installer from the
> [latest release](../../releases/latest). The APK installs next to the official
> LNReader as "LNReader Sync". The PC installer isn't code-signed: if Windows
> shows "Windows protected your PC", click _More info_ → _Run anyway_.
>
> **Turn on sync:** open the app and tap **Sign in with Google** when asked, or
> go to Settings → Backup → Turn on sync on the phone and Settings → Sync &
> backup on the PC. Use the same Google account everywhere: any number of
> phones and PCs can sync together.
>
> ### What syncs
>
> - Library, categories and installed extensions
> - Read chapters, reading progress and bookmarks
> - Reading time, so stats on each device include time read on the others
>
> Changes reach your other devices within seconds while the apps are open.
> Theme and reader settings stay on each device.
>
> ### Phone
>
> - **Reading stats:** today, last 7 and 30 days, all time, streak and a 30-day
>   chart (More → Statistics → Reading time), plus time read and time left on
>   each novel's page
> - **Reader timer** in the footer: this session and today's total
> - **Sync controls:** sync status icon in the Library, optional Wi-Fi-only sync,
>   and a data-used-this-month counter
> - **Download ahead** while reading, optionally only on Wi-Fi
> - **Continue reading** from the app icon (long-press)
> - **Updates:** checks this fork's releases on launch, or right away from
>   More → About → Check for updates
>
> ### PC app
>
> - Library, browse, updates, history, downloads and a full reader (page or
>   scroll mode, read aloud, auto-scroll, custom CSS, keyboard shortcuts)
> - Same themes and look as the phone, with a customisable layout
> - **Continue from your phone:** jump to the chapter the phone has reached
> - **Reading stats**, like on the phone
> - Extensions run in a sandbox, with alerts for extension updates
> - Automatic weekly backups (phone-compatible backup format)
> - **Updates itself** in the background
>
> ### More
>
> [Privacy policy](PRIVACY.md) · [Build the Android app](BUILD_ANDROID.md) ·
> [Google Cloud setup (for developers)](GOOGLE_SETUP.md)
>
> Not affiliated with the LNReader team. Everything below is the original LNReader README.

<p align="center">
  <a href="https://lnreader.app">
    <img src="./.github/readme-images/icon_new.png" align="center" width="128" />
  </a>
</p>

<h1 align="center">LNReader</h1>

<p align="center">
  LNReader is a free and open source light novel reader for Android, inspired by Tachiyomi.
</p>

<div align="center">
  <a href="https://discord.gg/QdcWN4MD63">
    <img alt="Discord Chat" src="https://img.shields.io/discord/835746409357246465.svg?logo=discord&logoColor=white&logoWidth=20&labelColor=5865F2&color=4752C4&label=discord&style=flat">
  </a>
  <a href="https://github.com/lnreader/lnreader/releases">
    <img alt="GitHub Downloads" src="https://img.shields.io/github/downloads/lnreader/lnreader/total?label=downloads&labelColor=27303D&color=0D1117&logo=github&logoColor=FFFFFF&style=flat">
  </a>
</div>

<div align="center">
  <img alt="GitHub Actions Workflow Status" src="https://img.shields.io/github/actions/workflow/status/lnreader/lnreader/build.yml?labelColor=27303D&style=flat">
  <a href="https://github.com/lnreader/lnreader/blob/main/LICENSE">
    <img alt="GitHub" src="https://img.shields.io/github/license/lnreader/lnreader?labelColor=27303D&color=1a73e8&style=flat">
  </a>
  <a title="Crowdin" target="_blank" href="https://crowdin.com/project/lnreader">
    <img src="https://badges.crowdin.net/lnreader/localized.svg">
  </a>
</div>

<h2 align="center">Download</h2>

<p align="center">
  <a href="https://github.com/lnreader/lnreader/releases/latest">
    <img alt="GitHub release (latest by date)" src="https://img.shields.io/github/v/release/lnreader/lnreader?label=Stable&labelColor=0d7377&color=084c4e&style=flat">
  </a>
  <a href="https://github.com/lnreader/lnreader/actions/workflows/build.yml">
    <img alt="Build Preview" src="https://github.com/lnreader/lnreader/actions/workflows/build.yml/badge.svg">
  </a>
</p>

<p align="center">
  Get the app from our <a href="https://github.com/lnreader/lnreader/releases">releases page</a>.
</p>

<p align="center">
  <em>Android 7.0 or higher.</em>
</p>

<h2 align="center">Screenshots</h2>

<p align="center">
  <img src="./.github/readme-images/screenshots.png" align="center" />
</p>

## Plugins

LNReader does not have any affiliation with the content providers available.

Plugin requests should be created at [lnreader-plugins](https://github.com/lnreader/lnreader-plugins).

## Translation

Help translate LNReader into your language on [Crowdin](https://crowdin.com/project/lnreader).

## Building & Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md)

## License

[MIT](https://github.com/lnreader/lnreader/blob/main/LICENSE)
