// Date/number/container-number formatting helpers, ported from Tideline.dc.html.
import { DAY, NOW } from './constants';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtD(ms: number): string {
  const d = new Date(ms);
  return String(d.getUTCDate()).padStart(2, '0') + ' ' + MON[d.getUTCMonth()];
}

export function fmtT(ms: number): string {
  const d = new Date(ms);
  return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
}

export function rel(ms: number): string {
  const diff = ms - NOW.getTime();
  const a = Math.abs(diff);
  const d = Math.floor(a / DAY);
  const h = Math.round((a % DAY) / 3_600_000);
  if (a < 3_600_000) return 'just now';
  if (d === 0) return diff > 0 ? `in ${h}h` : `${h}h ago`;
  if (d < 10) return diff > 0 ? `in ${d}d ${h}h` : `${d}d ago`;
  return diff > 0 ? `in ${d} days` : `${d} days ago`;
}

const CDV: Record<string, number> = {
  A: 10, B: 12, C: 13, D: 14, E: 15, F: 16, G: 17, H: 18, I: 19, J: 20, K: 21, L: 23, M: 24,
  N: 25, O: 26, P: 27, Q: 28, R: 29, S: 30, T: 31, U: 32, V: 34, W: 35, X: 36, Y: 37, Z: 38,
};

/** ISO 6346 container check digit for the first 10 characters of a container number. */
export function checkDigit(head: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = head[i] ?? '0';
    const v = CDV[ch] ?? Number(ch);
    sum += v * 2 ** i;
  }
  const m = sum % 11;
  return m === 10 ? 0 : m;
}

/** `MSCU7314020` -> `MSCU 731 4020`. */
export function pretty(no: string): string {
  return /^[A-Z]{4}\d{7}$/.test(no) ? `${no.slice(0, 4)} ${no.slice(4, 7)} ${no.slice(7)}` : no;
}
