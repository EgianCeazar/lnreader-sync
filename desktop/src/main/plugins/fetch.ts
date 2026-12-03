// `@libs/fetch` for plugins. Requests go through Electron's session, so
// they share cookies with the in-app browser window: solving a Cloudflare
// check there makes plugin requests work again, as on Android.
import { session } from 'electron';
import protobuf from 'protobufjs';

let userAgent = '';
let defaultUserAgent = '';

/** A normal Chrome user agent, without Electron's and the app's tokens. */
export function initUserAgent(custom = '') {
  defaultUserAgent = session.defaultSession
    .getUserAgent()
    .replace(/\s*(Electron|LNReader[\s-]?Desktop)\/\S+/gi, '');
  setUserAgent(custom);
}
/** Settings → Advanced → User agent; empty restores the default. */
export function setUserAgent(custom: string) {
  userAgent = custom.trim() || defaultUserAgent;
  session.defaultSession.setUserAgent(userAgent);
}
export const getDefaultUserAgent = () => defaultUserAgent;
export const getUserAgent = () => userAgent;

type FetchInit = RequestInit & { headers?: Record<string, string> | Headers };

const makeInit = (init?: FetchInit): FetchInit => {
  const defaults: Record<string, string> = {
    Accept: '*/*',
    'Accept-Language': '*',
    'Cache-Control': 'max-age=0',
    'User-Agent': userAgent,
  };
  if (!init) return { headers: defaults };
  if (init.headers instanceof Headers) {
    if (!init.headers.get('User-Agent'))
      init.headers.set('User-Agent', userAgent);
    return init;
  }
  return { ...init, headers: { ...defaults, ...(init.headers ?? {}) } };
};

const hasOrigin = (headers: FetchInit['headers']) =>
  headers instanceof Headers
    ? headers.has('Origin')
    : Object.keys(headers ?? {}).some(h => h.toLowerCase() === 'origin');

/**
 * Plugins are written for Android, where there are no browser CORS rules.
 * Chromium turns a request carrying a custom Origin header (plus any
 * non-simple header) into a CORS request that sites reject. Those requests
 * go through Node's HTTP client instead, sharing cookies with the app's
 * browser session; everything else uses Chromium's network stack.
 */
async function nodeFetch(url: string, init: FetchInit): Promise<Response> {
  const s = session.defaultSession;
  const headers = new Headers(init.headers as HeadersInit);
  if (!headers.has('Cookie')) {
    const cookies = await s.cookies.get({ url });
    if (cookies.length)
      headers.set(
        'Cookie',
        cookies.map(c => `${c.name}=${c.value}`).join('; '),
      );
  }
  const res = await fetch(url, { ...init, headers });
  for (const line of res.headers.getSetCookie()) {
    const [pair, ...attrs] = line.split(';');
    const eq = pair.indexOf('=');
    if (eq < 1) continue;
    const attr = (name: string) =>
      attrs
        .find(a => a.trim().toLowerCase().startsWith(name))
        ?.split('=')[1]
        ?.trim();
    const maxAge = Number(attr('max-age'));
    const expires = attr('expires');
    await s.cookies
      .set({
        url,
        name: pair.slice(0, eq).trim(),
        value: pair.slice(eq + 1).trim(),
        domain: attr('domain'),
        path: attr('path') ?? '/',
        secure: attrs.some(a => a.trim().toLowerCase() === 'secure'),
        httpOnly: attrs.some(a => a.trim().toLowerCase() === 'httponly'),
        expirationDate: Number.isFinite(maxAge)
          ? Date.now() / 1000 + maxAge
          : expires
          ? Date.parse(expires) / 1000
          : undefined,
      })
      .catch(() => {});
  }
  return res;
}

export const fetchApi = (url: string, init?: FetchInit): Promise<Response> => {
  const full = makeInit(init);
  return hasOrigin(full.headers)
    ? nodeFetch(url, full)
    : session.defaultSession.fetch(url, full);
};

export const fetchText = async (
  url: string,
  init?: FetchInit,
  encoding?: string,
): Promise<string> => {
  try {
    const res = await fetchApi(url, init);
    if (!res.ok) return '';
    const buf = await res.arrayBuffer();
    return new TextDecoder(encoding || 'utf-8').decode(buf);
  } catch {
    return '';
  }
};

interface ProtoRequestInit {
  proto: string;
  requestType: string;
  requestData?: unknown;
  responseType: string;
}

/** gRPC-web style request, same framing as LNReader's fetchProto. */
export const fetchProto = async (
  protoInit: ProtoRequestInit,
  url: string,
  init?: FetchInit,
) => {
  const root = protobuf.parse(protoInit.proto).root;
  const RequestMessage = root.lookupType(protoInit.requestType);
  if (RequestMessage.verify(protoInit.requestData as object))
    throw new Error('Invalid Proto');
  const encoded = RequestMessage.encode(
    protoInit.requestData as object,
  ).finish();
  const body = new Uint8Array(5 + encoded.length);
  new DataView(body.buffer).setUint32(1, encoded.length);
  body.set(encoded, 5);
  const res = await fetchApi(url, { method: 'POST', ...makeInit(init), body });
  const payload = new Uint8Array(await res.arrayBuffer());
  const length = new DataView(payload.buffer).getUint32(1);
  const ResponseMessage = root.lookupType(protoInit.responseType);
  return ResponseMessage.decode(payload.slice(5, 5 + length));
};

export async function downloadToBuffer(
  url: string,
  init?: FetchInit,
): Promise<Buffer> {
  const res = await fetchApi(url, init);
  if (!res.ok) throw new Error(`${url} responded with ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
