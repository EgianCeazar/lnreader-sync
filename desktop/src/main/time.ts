// LNReader on Android stores readTime as local "YYYY-MM-DD HH:MM:SS";
// the desktop app and sync records use ISO 8601 UTC.
const p2 = (n: number) => String(n).padStart(2, '0');

export function toIso(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  if (/T.*(Z|[+-]\d{2}:?\d{2})$/.test(v)) return new Date(v).toISOString();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();
}

export function toAndroidLocal(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(
    d.getHours(),
  )}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}
