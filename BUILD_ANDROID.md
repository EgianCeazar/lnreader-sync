# Building LNReader Sync (the Android fork)

The Android app is this repo's root folder. It installs **next to** the official LNReader
(app id `com.rajarsheechatterjee.LNReader.sync`, name "LNReader Sync").

## What the fork changes

| File                                                                                                           | Change                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/services/sync/engine.ts`, `drive.ts`                                                                      | Shared sync engine + Drive transport (identical copies of `desktop/src/sync/`)                                                    |
| `src/services/sync/schema.ts`                                                                                  | Sync tables and SQLite triggers that log every change to read state, progress, bookmarks, library and categories                  |
| `src/services/sync/androidStore.ts`                                                                            | Database side of sync (apply remote changes, turn logged changes into records)                                                    |
| `src/services/sync/index.ts`                                                                                   | Google sign-in, first-launch prompt, auto-sync (app open, every minute via Drive's change feed, after reading, app to background) |
| `src/services/sync/stubs.ts`                                                                                   | Novels first seen through sync are fetched from their source when opened                                                          |
| `src/screens/settings/SettingsBackupScreen/Components/SyncSection.tsx`                                         | "Sync with LNReader Desktop" in Settings → Backup                                                                                 |
| `src/database/db.ts`, `App.tsx`, `SettingsBackupScreen/index.tsx`, `useNovel/store-helper/bootstrapService.ts` | One- or two-line hooks                                                                                                            |
| `app.json`                                                                                                     | App id and name                                                                                                                   |
| `screens/reader/hooks/useChapter.ts`                                                                           | Sync shortly after finishing a chapter or closing the reader                                                                      |
| `plugins/android/android-build-types.gradle`                                                                   | Release signing with the private key, and a Windows build fix                                                                     |
| `tsconfig.json`, `eslint.config.js`                                                                            | Leave the `desktop/` folder to its own tooling                                                                                    |

Keeping upstream changes small makes `git pull upstream` merges easy.

## Build (Windows, Git Bash)

Needs Android Studio (SDK + its bundled JDK), Node 22+, and corepack.

```bash
cd lnreader-sync      # this repo
export JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
corepack pnpm install
corepack pnpm run generate:env:release
npx expo prebuild --platform android --clean --no-install
cd android && ./gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The APK ends up in `android/android/app/build/outputs/apk/release/`.

## Signing key and ANDROID_SHA1

Release builds are signed with the **private** key in a `keys` folder **next to**
this repo folder (`lnreader-sync-release.jks` + `keystore.properties` with its
password; never inside the repo), wired up in
`android/plugins/android/android-build-types.gradle`. If that folder is missing the
build falls back to the public debug key, which won't match the Google client.

```
ANDROID_SHA1 = C5:3F:EC:64:B1:57:11:5C:D9:C0:DB:B5:5D:1B:A3:28:2F:A6:23:D4
package      = com.rajarsheechatterjee.LNReader.sync
```

**Back up the keys folder** (password manager, a USB stick, a private cloud
folder) and never put it in git. Without it you can't ship updates that install
over the existing app, and a new key means a new SHA-1 in Google Cloud.

Print the SHA-1 again with:

```bash
"/c/Program Files/Android/Android Studio/jbr/bin/keytool.exe" -list -v \
  -keystore ../keys/lnreader-sync-release.jks | grep SHA1
```

## Windows: long paths in the native build

The ninja 1.10.2 that ships with the SDK's CMake 3.22.1 can't use paths over
260 characters, and `react-native-reanimated` produces some. Replace
`%LOCALAPPDATA%\Android\Sdk\cmake\3.22.1\bin\ninja.exe` with ninja 1.12.1+
(https://github.com/ninja-build/ninja/releases), with Windows long paths enabled.

## Updating from upstream

```bash
git remote add upstream https://github.com/lnreader/lnreader.git   # once
git fetch upstream && git merge upstream/master
```
