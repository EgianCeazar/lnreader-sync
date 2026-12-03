# Google Cloud setup for LNReader sync

**Who does this:** whoever builds the apps, **once**. The results are built
into both apps, so the people who install them only ever tap
**Sign in with Google**. Free; about 10 minutes.

Both apps sync through a hidden "app folder" in each user's own Google
Drive. Google only lets apps from the **same Google Cloud project** see that
folder, so you create one project and two sign-in clients in it: one for the
PC app, one for the phone app.

## 1. Create the project

1. Open https://console.cloud.google.com/ and sign in.
2. Top bar → project picker → **New project** → name it `LNReader Sync` → **Create**, then select it.
3. Go to **APIs & Services → Library**, search **Google Drive API**, click **Enable**.

## 2. Consent screen (what users see when they sign in)

1. **APIs & Services → OAuth consent screen** (may show as **Google Auth Platform → Branding**).
2. App name `LNReader Sync`, your email as support and developer contact. Audience: **External**.
3. App home page and privacy policy links: any public page works (a GitHub
   repo README or a GitHub Pages page saying "sync data stays in your own
   Google Drive app folder; nothing is sent anywhere else").
4. **Data access / Scopes → Add or remove scopes**: tick only
   `.../auth/drive.appdata` (See, create, and delete its own configuration data in your Google Drive).
   Save.
5. **Audience → Publish app** (switch from _Testing_ to _In production_).
   In _Testing_, Google signs users out every 7 days and only listed test
   users can sign in. `drive.appdata` is a non-sensitive scope, so no
   security review is needed. If Google asks for brand verification (for the
   app name and logo to show), submit it; it's a short check of the links above.

## 3. Client for the PC (Desktop app)

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type **Desktop app**, name `LNReader Desktop` → **Create**.
3. Copy `desktop/src/main/sync/google-client.example.json` to
   `google-client.json` next to it, put the **Client ID** and **Client secret**
   in, then rebuild the desktop app (`npm run build`). That file is kept out of
   git so the secret isn't flagged by secret scanners; it is baked into builds. For desktop apps Google treats this secret
   as not confidential (sign-in is protected with PKCE), so shipping it is normal.

Users now get a "Keep your phone and PC in step" prompt on first launch, or
**Settings → Sync → Sign in with Google and turn on sync**.

## 4. Client for the phone (Android)

1. **Create credentials → OAuth client ID** again.
2. Application type **Android**, name `LNReader Sync Android`.
3. Package name: `com.rajarsheechatterjee.LNReader.sync`
4. SHA-1 certificate fingerprint: `ANDROID_SHA1` in BUILD_ANDROID.md (the
   private key the APK is signed with). → **Create**.
   Nothing needs to be copied into the app: Google recognises it by package name + key.

Users get a "Sync with your other devices?" prompt on first launch, or
**More → Settings → Backup → Turn on sync**.

## Troubleshooting

- **DEVELOPER_ERROR on the phone**: the package name or SHA-1 in step 4 doesn't match the
  installed APK (e.g. an APK built before the private key existed).
- **Devices don't see each other**: both clients must be in the same project, and both
  devices signed in with the same Google account.
- **"Drive access was not granted"**: on Google's consent screen, tick the Drive permission.
- **Advanced / testing:** a different Desktop client can still be pasted in
  Settings → Sync when the build has none; a pasted client overrides the built-in one.
