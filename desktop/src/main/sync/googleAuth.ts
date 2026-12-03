// Google sign-in for the desktop app: OAuth 2.0 for installed apps
// (system browser + loopback redirect + PKCE). The refresh token is stored
// encrypted with the OS keychain (Electron safeStorage).
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { safeStorage, shell } from 'electron';
import { DRIVE_SCOPE } from '../../sync/drive';

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface TokenStore {
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}

const b64url = (b: Buffer) =>
  b
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export class GoogleAuth {
  private access: { token: string; expires: number } | null = null;

  constructor(
    private store: TokenStore,
    private client: () => OAuthClient | null,
  ) {}

  get signedInAs(): string | null {
    return this.store.get('googleEmail');
  }
  get isSignedIn(): boolean {
    return !!this.store.get('googleRefreshToken');
  }

  private saveRefreshToken(token: string) {
    const value = safeStorage.isEncryptionAvailable()
      ? 'enc:' + safeStorage.encryptString(token).toString('base64')
      : 'raw:' + token;
    this.store.set('googleRefreshToken', value);
  }
  private loadRefreshToken(): string | null {
    const v = this.store.get('googleRefreshToken');
    if (!v) return null;
    if (v.startsWith('enc:'))
      return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    return v.slice(4);
  }

  signOut() {
    this.store.set('googleRefreshToken', null);
    this.store.set('googleEmail', null);
    this.access = null;
  }

  /** Opens the browser for consent and waits for the redirect (5 min max). */
  async signIn(): Promise<string> {
    const client = this.client();
    if (!client)
      throw new Error('Enter the Google OAuth client ID and secret first.');
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    const state = b64url(randomBytes(16));

    const { code, redirectUri } = await new Promise<{
      code: string;
      redirectUri: string;
    }>((resolve, reject) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const err = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        if (!code && !err) {
          res.writeHead(404).end();
          return;
        }
        const ok = !!code && url.searchParams.get('state') === state;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><body style="font-family:system-ui;background:#14161a;color:#e6e3dc;display:grid;place-items:center;height:90vh">
           <h2>${
             ok
               ? 'Signed in. You can close this tab and return to LNReader Desktop.'
               : 'Sign-in failed: ' + (err ?? 'bad state')
           }</h2></body></html>`,
        );
        clearTimeout(timer);
        server.close();
        if (ok) resolve({ code: code!, redirectUri });
        else
          reject(
            new Error(`Google sign-in failed: ${err ?? 'state mismatch'}`),
          );
      });
      let redirectUri = '';
      const timer = setTimeout(() => {
        server.close();
        reject(new Error('Sign-in timed out.'));
      }, 5 * 60 * 1000);
      server.listen(0, '127.0.0.1', () => {
        redirectUri = `http://127.0.0.1:${
          (server.address() as AddressInfo).port
        }`;
        const params = new URLSearchParams({
          client_id: client.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: `openid email ${DRIVE_SCOPE}`,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state,
        });
        shell.openExternal(
          `https://accounts.google.com/o/oauth2/v2/auth?${params}`,
        );
      });
    });

    const tokens = await this.tokenRequest({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    if (!tokens.refresh_token)
      throw new Error(
        'Google did not return a refresh token. Try signing in again.',
      );
    if (!String(tokens.scope ?? '').includes(DRIVE_SCOPE)) {
      throw new Error(
        'Drive access was not granted. Tick the Google Drive permission on the consent screen.',
      );
    }
    this.saveRefreshToken(tokens.refresh_token);
    this.access = {
      token: tokens.access_token,
      expires: Date.now() + (tokens.expires_in - 60) * 1000,
    };
    const email = tokens.id_token ? decodeJwtEmail(tokens.id_token) : null;
    this.store.set('googleEmail', email);
    return email ?? 'Google account';
  }

  async getAccessToken(): Promise<string> {
    if (this.access && Date.now() < this.access.expires)
      return this.access.token;
    const refresh = this.loadRefreshToken();
    if (!refresh) throw new Error('Not signed in to Google.');
    const tokens = await this.tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    this.access = {
      token: tokens.access_token,
      expires: Date.now() + (tokens.expires_in - 60) * 1000,
    };
    return this.access.token;
  }

  private async tokenRequest(params: Record<string, string>) {
    const client = this.client();
    if (!client) throw new Error('Google OAuth client is not configured.');
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        ...params,
      }),
    });
    const data = (await res.json()) as Record<string, any>;
    if (!res.ok) {
      if (data.error === 'invalid_grant') this.signOut();
      throw new Error(
        `Google sign-in error: ${
          data.error_description ?? data.error ?? res.status
        }`,
      );
    }
    return data;
  }
}

function decodeJwtEmail(jwt: string): string | null {
  try {
    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'),
    );
    return payload.email ?? null;
  } catch {
    return null;
  }
}
