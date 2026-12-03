# LNReader Sync — Privacy Policy

_Last updated: December 3, 2026_

LNReader Sync is the Android app and the LNReader Desktop PC app from this
repository. This policy covers the optional **Sync with your other devices**
feature, which uses Google sign-in.

## What the apps access

When you turn on sync and sign in with Google, the apps ask for:

- **Your Google account's email address** (`userinfo.email`, `openid`), shown
  in the app so you can see which account is syncing.
- **The app's own hidden folder in your Google Drive** (`drive.appdata`). The
  apps can only see files they created there. They **cannot** see, read or
  change any other files in your Drive.

## What is stored, and where

Sync stores small files in that hidden Drive folder describing your library:
which novels are in your library and in which categories, read chapters,
reading progress, bookmarks, installed source extensions and repositories, and
a random device ID with a device name (for example your PC's name).

That data lives **only in your own Google Drive** and on your own devices.
There is no LNReader Sync server. The developer never receives, sees, stores,
sells or shares your data, and the apps contain no analytics or ads.

The sign-in tokens are kept on your devices (the desktop app keeps them
encrypted with your operating system's credential storage where available).

## Deleting your data

- In the app, turn off sync (Settings → Sync on PC, Settings → Backup on Android).
- You can remove the app's access at any time at
  <https://myaccount.google.com/permissions>; you can delete its hidden data
  under Google Drive → Settings → Manage apps → LNReader Sync → Delete hidden app data.

## Google API data

The apps' use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. Google data is used only to provide
sync between your own devices.

## Contact

Questions: open an issue at <https://github.com/EgianCeazar/lnreader-sync/issues>.
