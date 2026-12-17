import type { IkiModel, IkiPart } from "@ikijs/format";
import { landParts } from "@ikijs/engine";
import { rgba, type Rig } from "./rig.ts";
import type { Semantic } from "./document.ts";
import { prepare, type Point, type Pin } from "./tps.ts";
import { styled } from "./styled.ts";
import type { Frame, Pose } from "./sampling.ts";
export type TurnOptions = {
  strategy: "iki" | "styled" | "tps";
  strength?: number;
  pins?: Pin[];
  semantics?: Record<string, Semantic>;
  axes?: Partial<Record<"yaw" | "pitch" | "left" | "right", string>>;
};
export type Box = { center: Point; rx: number; ry: number };
export type Feature = Box & Semantic & { id: string };
export type Turn = {
  options: TurnOptions;
  features: Feature[];
  ring: Point[];
  axes: Required<NonNullable<TurnOptions["axes"]>>;
  warnings: string[];
};
export type TurnModel = IkiModel & { turn?: Turn };
export function semantic(p: IkiPart): Semantic {
  const m = /^(.*)_(L|R)$/.exec(p.id);
  return {
    role: m?.[1] ?? p.id,
    side: m ? (m[2] === "R" ? "left" : "right") : "center",
  };
}
const ocular = ["eye", "iris", "lash", "lash_closed", "lash_smile"];
const roles = [
  ...ocular,
  "brow",
  "face",
  "mouth",
  "nose",
  "blush",
  "ear",
  "freckle",
];
const point = (p: unknown) =>
  Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
function checkOptions(o: TurnOptions) {
  if (!o || !["iki", "styled", "tps"].includes(o.strategy))
    throw Error("TURN_STRATEGY");
  const allowed = [
    "strategy",
    ...(o.strategy === "iki"
      ? []
      : ["axes", "semantics", o.strategy === "styled" ? "strength" : "pins"]),
  ];
  for (const k of Object.keys(o))
    if (!allowed.includes(k)) throw Error("TURN_OPTION " + k);
  if (
    o.strength !== undefined &&
    (!Number.isFinite(o.strength) || o.strength < 0 || o.strength > 1)
  )
    throw Error("TURN_STRENGTH expected 0..1");
  if (
    [o.axes, o.semantics].some(
      (m) =>
        m !== undefined && (!m || typeof m !== "object" || Array.isArray(m)),
    )
  )
    throw Error("TURN_MAPPING");
  if (
    o.pins !== undefined &&
    (!Array.isArray(o.pins) ||
      o.pins.length > 96 ||
      o.pins.some(
        (p) =>
          !p ||
          !point(p.at) ||
          (p.depth !== undefined && !Number.isFinite(p.depth)) ||
          [p.yawDelta, p.pitchDelta].some(
            (d) => d !== undefined && !point(d),
          ) ||
          Object.keys(p).some(
            (k) => !["at", "depth", "yawDelta", "pitchDelta"].includes(k),
          ),
      ))
  )
    throw Error("TURN_PINS expected at most 96 finite control points");
}
// Work in neutral centered pixels. Only sample the part's own UV rectangle.
function coverage(rig: Rig, p: IkiPart, xy: Float32Array) {
  const png = rig.images.get(p.id);
  if (!png) throw Error("TURN_MISSING_TEXTURE " + p.id);
  const { width, height, data } = rgba(png),
    uv = p.texture?.uv ?? { x: 0, y: 0, width: 1, height: 1 };
  const x0 = Math.round(uv.x * width),
    y0 = Math.round(uv.y * height),
    w = Math.round(uv.width * width),
    h = Math.round(uv.height * height);
  if (x0 < 0 || y0 < 0 || w <= 0 || h <= 0 || x0 + w > width || y0 + h > height)
    throw Error("TURN_UV " + p.id);
  const alpha = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < w &&
    y < h &&
    data[((y + y0) * width + x + x0) * 4 + 3] >= 128;
  let l = w,
    t = h,
    r = 0,
    b = 0,
    minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < xy.length; i += 2) {
    minX = Math.min(minX, xy[i]);
    maxX = Math.max(maxX, xy[i]);
    minY = Math.min(minY, xy[i + 1]);
    maxY = Math.max(maxY, xy[i + 1]);
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha(x, y)) {
        l = Math.min(l, x);
        r = Math.max(r, x + 1);
        t = Math.min(t, y);
        b = Math.max(b, y + 1);
      }
  const dx = (maxX - minX) / w,
    dy = (maxY - minY) / h;
  if (!(r > l && b > t && dx > 0 && dy > 0 && Number.isFinite(dx + dy)))
    throw Error("TURN_EMPTY_COVERAGE " + p.id);
  const box: Box = {
    center: [minX + (dx * (r + l)) / 2, maxY - (dy * (t + b)) / 2],
    rx: (dx * (r - l)) / 2,
    ry: (dy * (b - t)) / 2,
  };
  return {
    box,
    inside: (x: number, y: number) =>
      alpha(Math.floor((x - minX) / dx), Math.floor((maxY - y) / dy)),
  };
}
function contour({ box, inside }: ReturnType<typeof coverage>) {
  const [cx, cy] = box.center,
    outline: Point[] = [],
    arc = [0],
    limit = Math.ceil(Math.hypot(box.rx, box.ry)) + 2;
  if (!inside(cx, cy) || limit > 32768)
    throw Error("TURN_FACE_CONTOUR expected a solid centered face");
  for (let j = 0; j <= 720; j++) {
    const a = (j * Math.PI) / 360,
      x = Math.sin(a),
      y = -Math.cos(a);
    let r = 0;
    while (r < limit && inside(cx + r * x, cy + r * y)) r++;
    const p: Point = [cx + r * x, cy + r * y];
    outline.push(p);
    if (j)
      arc.push(
        arc[j - 1] +
          Math.hypot(p[0] - outline[j - 1][0], p[1] - outline[j - 1][1]),
      );
  }
  return Array.from(
    { length: 24 },
    (_, i) => outline[arc.findIndex((v) => v >= (i * arc[720]) / 24)],
  );
}
export function resolveTurn(
  rig: Rig,
  options: TurnOptions,
  semantics = new Map<string, Semantic>(),
): Turn | undefined {
  checkOptions(options);
  if (options.strategy === "iki") return;
  const { model } = rig,
    warnings: string[] = [],
    features: Feature[] = [];
  const axes = {
    yaw: "ParamAngleX",
    pitch: "ParamAngleY",
    left: "ParamEyeROpen",
    right: "ParamEyeLOpen",
    ...options.axes,
  };
  if (Object.keys(axes).length !== 4 || new Set(Object.values(axes)).size !== 4)
    throw Error("TURN_AXES");
  for (const [k, id] of Object.entries(axes)) {
    const p = model.parameters.find((p) => p.id === id),
      angle = k === "yaw" || k === "pitch";
    if (
      !p ||
      (angle
        ? p.default !== 0 ||
          p.min >= 0 ||
          p.max <= 0 ||
          p.min < -30 ||
          p.max > 30
        : p.min !== 0 || p.max !== 1 || p.default !== 1)
    )
      throw Error(
        "TURN_AXIS " +
          k +
          " " +
          id +
          " expected " +
          (angle ? "degrees around 0 within ±30" : "0..1 default 1"),
      );
  }
  if (
    options.pins?.some((p) =>
      [
        ...p.at,
        ...(p.yawDelta ?? []),
        ...(p.pitchDelta ?? []),
        p.depth ?? 0,
      ].some(
        (x) =>
          Math.abs(x) > 2 * Math.max(model.canvas.width, model.canvas.height),
      ),
    )
  )
    throw Error("TURN_PIN_RANGE");
  const labels = new Map(
    model.parts.map((p) => [p.id, semantics.get(p.id) ?? semantic(p)]),
  );
  for (const [id, s] of Object.entries(options.semantics ?? {})) {
    if (
      !labels.has(id) ||
      !s ||
      (!roles.includes(s.role) && s.role !== "ignore") ||
      !["left", "right", "center"].includes(s.side)
    )
      throw Error("TURN_SEMANTIC " + id);
    labels.set(id, s);
  }
  for (const [id, s] of labels)
    if (
      !roles.includes(s.role) &&
      s.role !== "ignore" &&
      s.role !== "body" &&
      !s.role.startsWith("hair_")
    )
      warnings.push("IKI_ONLY " + id + " role " + s.role);
  const parts = model.parts.filter((p) =>
    roles.includes(labels.get(p.id)!.role),
  );
  const pts = landParts(
    model,
    {},
    parts.map((p) => p.id),
  );
  let ring: Point[] = [];
  for (const p of parts) {
    const s = labels.get(p.id)!;
    if (s.role === "face" && s.side !== "center")
      throw Error("TURN_SIDE expected centered face " + p.id);
    if ((ocular.includes(s.role) || s.role === "brow") && s.side === "center")
      throw Error("TURN_SIDE " + p.id);
    const c = coverage(rig, p, pts.get(p.id)!);
    features.push({ id: p.id, ...s, ...c.box });
    if (s.role === "face") ring = contour(c);
  }
  const unique = (role: string, side: Semantic["side"]) => {
    const a = features.filter((f) => f.role === role && f.side === side);
    if (a.length !== 1)
      throw Error(
        "TURN_EXPECT_ONE " + role + " " + side + " found " + a.length,
      );
    return a[0];
  };
  unique("face", "center");
  for (const side of ["left", "right"] as const) {
    const eye = unique("eye", side),
      group = features.filter((f) => f.side === side);
    if (!group.some((f) => f.role === "lash_closed"))
      warnings.push("NO_CLOSED_STROKE " + side + " eye fades on closure");
    for (const iris of group.filter((f) => f.role === "iris"))
      if (!parts.find((p) => p.id === iris.id)?.clip?.masks.includes(eye.id))
        throw Error("TURN_IRIS_MASK " + iris.id + " expected " + eye.id);
  }
  if (!features.some((f) => f.role === "nose"))
    warnings.push("NO_NOSE no separate nose, TPS uses face center");
  if (options.strategy === "styled" && options.strength === undefined)
    options = { ...options, strength: 0.7 };
  const turn = {
    options: structuredClone(options),
    features,
    ring,
    axes,
    warnings,
  };
  runtime(turn);
  return turn;
}
export function withTurn(rig: Rig, options: TurnOptions): Rig {
  const model: TurnModel = { ...rig.model },
    turn = resolveTurn(rig, options);
  if (turn) model.turn = turn;
  else delete model.turn;
  return { model, images: rig.images };
}
function makeTPS(t: Turn) {
  const f = t.features.find((f) => f.role === "face")!,
    nose = t.features.find((f) => f.role === "nose")?.center ?? f.center;
  const pins: Pin[] = t.ring.map((at) => ({ at }));
  for (const b of t.features)
    if (["eye", "mouth", "brow", "nose"].includes(b.role)) {
      for (const [u, v] of b.role === "nose"
        ? [[0, 0]]
        : [
            [0, 0],
            [-0.86, 0],
            [0.86, 0],
            [0, -0.8],
            [0, 0.8],
          ])
        pins.push({ at: [b.center[0] + u * b.rx, b.center[1] + v * b.ry] });
    }
  for (const p of t.options.pins ?? []) {
    const i = pins.findIndex(
      (q) => Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) < 1e-5,
    );
    if (i < 0) pins.push(p);
    else pins[i] = p;
  }
  const make = prepare({ profile: { ...f, nose }, pins });
  return (x: number, y: number) => {
    const warp = make(x, y);
    return (_: Feature, xy: Float32Array) => warp(xy);
  };
}
function compile(t: Turn) {
  const byId = new Map(t.features.map((f) => [f.id, f])),
    make = t.options.strategy === "tps" ? makeTPS(t) : styled(t);
  const cache = new Map<string, ReturnType<typeof make>>();
  return {
    byId,
    warp(x: number, y: number) {
      const key = x + "," + y;
      let w = cache.get(key);
      if (!w) {
        w = make(x, y);
        if (cache.size >= 768) cache.delete(cache.keys().next().value!);
        cache.set(key, w);
      }
      return w;
    },
  };
}
const compiled = new WeakMap<Turn, ReturnType<typeof compile>>();
function runtime(t: Turn) {
  let r = compiled.get(t);
  if (!r) {
    r = compile(t);
    compiled.set(t, r);
  }
  return r;
}
export const floor = 0.02;
export function blinkAxis(t: Turn, f: Feature) {
  return ["eye", "lash", "lash_smile"].includes(f.role) && f.side !== "center"
    ? t.axes[f.side]
    : undefined;
}
export function turnFrames(
  t: Turn,
  pose: Pose,
  parts: IkiPart[],
  base: (p: Pose, parts: IkiPart[]) => Map<string, Frame>,
) {
  const { byId, warp } = runtime(t),
    { yaw, pitch } = t.axes,
    x = pose[yaw] ?? 0,
    y = pose[pitch] ?? 0;
  if (!Number.isFinite(x + y) || Math.max(Math.abs(x), Math.abs(y)) > 30)
    throw Error("TURN_ANGLE expected ±30");
  const outside = parts.filter((p) => !byId.has(p.id)),
    inside = parts.filter((p) => byId.has(p.id));
  const frames = outside.length
    ? base(pose, outside)
    : new Map<string, Frame>();
  if (!inside.length) return frames;
  const q = { ...pose, [yaw]: 0, [pitch]: 0 },
    raw = base(q, inside),
    safePose = { ...q };
  const clamped = inside.filter((p) => {
    const a = blinkAxis(t, byId.get(p.id)!);
    if (!a || (pose[a] ?? 1) >= floor) return false;
    safePose[a] = floor;
    return true;
  });
  const safe = clamped.length ? base(safePose, clamped) : undefined;
  const deform = x || y ? warp(x, y) : undefined;
  for (const p of inside) {
    const f = byId.get(p.id)!,
      a = blinkAxis(t, f),
      r = raw.get(p.id)!,
      s = safe?.get(p.id),
      xy = s?.xy ?? r.xy;
    const alpha =
      s && a && f.role !== "lash_smile"
        ? r.alpha * Math.max(0, pose[a] / floor)
        : r.alpha;
    frames.set(p.id, { xy: deform ? deform(f, xy) : xy, alpha });
  }
  return new Map(parts.map((p) => [p.id, frames.get(p.id)!]));
}
