// Adapted from PSD2Live 3.14.0 TurnStyle.kt. See THIRD_PARTY_NOTICES.md.
import { rows, u, v, signed } from "./weights.ts";
function cheb(n: number, x: number, rest: number) {
  const a = [1, x],
    b = [1, rest];
  for (let i = 2; i <= n; i++) {
    a.push(2 * x * a[i - 1] - a[i - 2]);
    b.push(2 * rest * b[i - 1] - b[i - 2]);
  }
  return a.slice(1).map((v, i) => v - b[i + 1]);
}
export function moves(x: number, y: number) {
  const a = cheb(u, signed ? x : 2 * Math.abs(x) - 1, signed ? 0 : -1),
    p = cheb(v, y, 0),
    basis = [...a, ...p, ...a.flatMap((i) => p.map((j) => i * j))];
  return Object.fromEntries(
    rows.map(([key, values]) => [
      key,
      values.reduce((s, t, i) => s + t * basis[i], 0),
    ]),
  ) as Record<string, number>;
}
