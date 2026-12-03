// Port of LNReader's src/plugins/helpers/pluginError.ts (MIT), exposed to
// plugins as `@libs/pluginError`.

export enum NovelStatus {
  Unknown = 'Unknown',
  Ongoing = 'Ongoing',
  Completed = 'Completed',
  Licensed = 'Licensed',
  PublishingFinished = 'Publishing Finished',
  Cancelled = 'Cancelled',
  OnHiatus = 'On Hiatus',
  STUB = 'STUB',
  Inactive = 'Inactive',
}

export enum PluginError {
  Captcha = 'Captcha error, please open in webview',
  Cloudflare = 'Cloudflare is blocking requests. Try again later.',
  RateLimited = 'Too many requests (429). Please try again later.',
  NotFound = 'Content not found (404), it may have been removed from this source.',
  NovelNotFound = 'Novel not found (404), it may have been removed from this source.',
  ChapterNotFound = 'Chapter not found (404), it may have been removed from this source.',
  AuthRequired = 'Authentication required. Please log in via WebView.',
  EmptyContent = 'No readable content was found.',
  InvalidResponse = 'Invalid response from source.',
  NetworkError = 'Could not reach site, please try to open in webview.',
}

type PluginErrorCode = `${PluginError}`;
type PluginErrorInstance = Error & {
  code: PluginErrorCode;
  status?: number;
  url?: string;
};

const CODES: readonly string[] = Object.values(PluginError);

const STATUS_TO_CODE: Record<number, PluginErrorCode> = {
  401: PluginError.AuthRequired,
  403: PluginError.Cloudflare,
  404: PluginError.NotFound,
  429: PluginError.RateLimited,
  503: PluginError.Cloudflare,
};

const CHALLENGE_TITLES = [
  'bot verification',
  'you are being redirected...',
  'un instant...',
  'one moment...',
  'just a moment...',
  'redirecting...',
  'attention required! | cloudflare',
];

function hostBase(url: string): string {
  const m = url.match(/^https?:\/\/([^/?#]+)/i);
  const host = (m ? m[1] : '').toLowerCase().replace(/^www\./, '');
  const parts = host.split('.');
  if (parts.length > 1) parts.pop();
  return parts.join('.');
}

export function createPluginError(
  code: PluginErrorCode,
  options?: { status?: number; message?: string; url?: string },
): PluginErrorInstance {
  const error = new Error(options?.message || code) as PluginErrorInstance;
  error.name = 'PluginError';
  error.code = code;
  if (options?.status !== undefined) error.status = options.status;
  if (options?.url) error.url = options.url;
  return error;
}

export function httpError(status: number, message?: string, url?: string) {
  const code = STATUS_TO_CODE[status] ?? PluginError.NetworkError;
  const fallback =
    code === PluginError.NetworkError && status
      ? `Could not reach site (${status}), please try to open in webview.`
      : code;
  return createPluginError(code, { status, message: message || fallback, url });
}

export function checkResponse(
  response: Response,
  options?: {
    search?: boolean;
    notFoundCode?: PluginErrorCode;
    message?: string;
  },
): Response {
  if (response.ok || (options?.search && response.status === 404))
    return response;
  if (response.status === 404 && options?.notFoundCode) {
    throw createPluginError(options.notFoundCode, {
      status: response.status,
      message: options.message,
      url: response.url || undefined,
    });
  }
  throw httpError(response.status, options?.message, response.url || undefined);
}

export function isChallengeHtml(
  html: string,
  requestUrl?: string,
  responseUrl?: string,
): boolean {
  if (requestUrl && responseUrl) {
    const a = hostBase(requestUrl);
    const b = hostBase(responseUrl);
    if (a && b && a !== b) return true;
  }
  const m = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = m ? m[1].trim().toLowerCase() : '';
  if (!title) return false;
  return CHALLENGE_TITLES.includes(title) || /\bcloudflare\b/i.test(title);
}

export function assertNoChallenge(
  html: string,
  requestUrl?: string,
  responseUrl?: string,
  message?: string,
) {
  if (isChallengeHtml(html, requestUrl, responseUrl)) {
    throw createPluginError(PluginError.Captcha, {
      status: 403,
      message,
      url: responseUrl || requestUrl,
    });
  }
}

export function isPluginError(error: unknown): error is PluginErrorInstance {
  if (!(error instanceof Error)) return false;
  const code = (error as Partial<PluginErrorInstance>).code;
  return typeof code === 'string' && CODES.includes(code);
}
