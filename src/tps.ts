// Standalone evaluator middleware. Origin and scale follow the caller's canvas, +Y up.
export type Point = [number, number];
export type Profile = { center: Point; rx: number; ry: number; nose: Point };
export type Pin = {
  at: Point;
  depth?: number;
  yawDelta?: Point;
  pitchDelta?: Point;
};
export type Config = {
  profile: Profile;
  pins: Pin[];
  mode?: "tps" | "analytic";
  smooth?: number;
};
const U = (r2: number) => (r2 === 0 ? 0 : 0.5 * r2 * Math.log(r2));
// Bookstein's augmented interpolation system, solved once for all scalar channels.
export function fit(points: Point[], values: number[][], smooth = 0) {
  const n = points.length,
    N = n + 3,
    C = values[0]?.length;
  if (
    !C ||
    n < 3 ||
    values.length !== n ||
    smooth < 0 ||
    !Number.isFinite(smooth)
  )
    throw Error("invalid TPS dimensions");
  const A = Array.from({ length: N }, () => new Float64Array(N + C));
  for (let i = 0; i < n; i++) {
    const [x, y] = points[i];
    if (
      !Number.isFinite(x + y) ||
      values[i].length !== C ||
      !values[i].every(Number.isFinite)
    )
      throw Error("invalid pin");
    for (let j = 0; j < i; j++) {
      const r2 = (x - points[j][0]) ** 2 + (y - points[j][1]) ** 2;
      if (r2 < 1e-12) throw Error("duplicate pin");
      A[i][j] = A[j][i] = U(r2);
    }
    A[i][i] = smooth;
    [1, x, y].forEach((v, k) => (A[i][n + k] = A[n + k][i] = v));
    A[i].set(values[i], N);
  }
  for (let j = 0; j < N; j++) {
    let p = j;
    for (let i = j + 1; i < N; i++)
      if (Math.abs(A[i][j]) > Math.abs(A[p][j])) p = i;
    if (Math.abs(A[p][j]) < 1e-11) throw Error("singular pins");
    [A[j], A[p]] = [A[p], A[j]];
    const d = A[j][j];
    for (let k = j; k < N + C; k++) A[j][k] /= d;
    for (let i = 0; i < N; i++)
      if (i !== j) {
        const s = A[i][j];
        for (let k = j; k < N + C; k++) A[i][k] -= s * A[j][k];
      }
  }
  return (x: number, y: number, out = new Float64Array(C)) => {
    for (let c = 0; c < C; c++)
      out[c] = A[n][N + c] + A[n + 1][N + c] * x + A[n + 2][N + c] * y;
    for (let i = 0; i < n; i++) {
      const r = U((x - points[i][0]) ** 2 + (y - points[i][1]) ** 2);
      for (let c = 0; c < C; c++) out[c] += A[i][N + c] * r;
    }
    return out;
  };
}
// Smooth rounded cap with a small extra nose relief, dimensions in neutral pixels.
export function depth(f: Profile, x: number, y: number) {
  const u = (x - f.center[0]) / f.rx,
    v = (y - f.center[1]) / f.ry;
  const d2 = ((x - f.nose[0]) / f.rx) ** 2 + ((y - f.nose[1]) / f.ry) ** 2;
  return (
    f.rx *
    (0.18 +
      0.49 * Math.exp(-1.35 * (u * u + v * v)) +
      0.085 * Math.exp(-18 * d2))
  );
}
export function prepare(cfg: Config) {
  const { profile: f, pins } = cfg,
    [cx, cy] = f.center;
  if (!(f.rx > 0 && f.ry > 0 && Number.isFinite(f.rx + f.ry)))
    throw Error("invalid profile");
  const hasEdits = pins.some((p) => p.yawDelta || p.pitchDelta);
  const surface =
    cfg.mode === "analytic"
      ? null
      : fit(
          pins.map(({ at: [x, y] }) => [(x - cx) / f.rx, (y - cy) / f.ry]),
          pins.map((p) => [
            p.depth ?? depth(f, ...p.at),
            ...(hasEdits
              ? [...(p.yawDelta ?? [0, 0]), ...(p.pitchDelta ?? [0, 0])]
              : []),
          ]),
          cfg.smooth ?? 0.0001,
        );
  const channels = new WeakMap<Float32Array, Float64Array>();
  return (yaw: number, pitch: number) => {
    if (
      !Number.isFinite(yaw + pitch) ||
      Math.max(Math.abs(yaw), Math.abs(pitch)) > 30
    )
      throw Error("angle outside validated range");
    const a = (yaw * Math.PI) / 180,
      b = (pitch * Math.PI) / 180,
      sa = Math.sin(a),
      sb = Math.sin(b),
      sx = 1 + 0.35 * (Math.cos(a) - 1),
      sy = 1 + 0.35 * (Math.cos(b) - 1);

    return (xy: Float32Array) => {
      if (!a && !b) return xy;
      const result = new Float32Array(xy.length);
      let values = channels.get(xy);
      if (!values) {
        values = new Float64Array((5 * xy.length) / 2);
        for (let j = 0; j < xy.length; j += 2) {
          const at = (5 * j) / 2;
          if (surface)
            surface(
              (xy[j] - cx) / f.rx,
              (xy[j + 1] - cy) / f.ry,
              values.subarray(at, at + 5),
            );
          else values[at] = depth(f, xy[j], xy[j + 1]);
        }
        channels.set(xy, values);
      }
      for (let i = 0; i < xy.length; i += 2) {
        const x = xy[i],
          y = xy[i + 1];
        const at = (5 * i) / 2,
          z = values[at];
        result[i] =
          cx +
          (x - cx) * sx +
          sa * z +
          2 * (sa * values[at + 1] + sb * values[at + 3]);
        result[i + 1] =
          cy +
          (y - cy) * sy +
          0.8 * sb * z +
          2 * (sa * values[at + 2] + sb * values[at + 4]);
      }
      return result;
    };
  };
}
