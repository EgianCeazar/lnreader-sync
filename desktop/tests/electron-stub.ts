// Minimal stand-in for the parts of Electron the core uses, so the database,
// plugin runtime and backup code can be tested with plain Node.
export const session = {
  defaultSession: {
    getUserAgent: () =>
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    setUserAgent: () => {},
    fetch: (url: string, init?: RequestInit) => fetch(url, init),
    cookies: { get: async () => [], set: async () => {} },
  },
};
export class BrowserWindow {
  constructor() {
    throw new Error('BrowserWindow is not available in tests');
  }
}
