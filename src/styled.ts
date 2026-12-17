// Adapted from PSD2Live 3.14.0 FaceTurn, FeatureTurn and LowerFaceTurn.
// See THIRD_PARTY_NOTICES.md for scope and attribution.
import { moves } from "./style.ts";
import { fit } from "./tps.ts";
import type { Turn, Feature } from "./turn.ts";
export function styled(t: Turn) {
  const strength = t.options.strength ?? 0.7;
  const face = t.features.find((f) => f.role === "face")!,
    unit = face.rx * 2,
    eyes = t.features
      .filter((f) => f.role === "eye")
      .sort((a, b) => a.center[0] - b.center[0]),
    eyeY = eyes[0].center[1],
    chin = face.center[1] - face.ry;
  const from = t.ring.slice();
  for (let c = -1; c <= 1; c++)
    for (let r = 0; r < 5; r++)
      from.push([
        face.center[0] + c * 0.12 * unit,
        eyeY + (chin - eyeY) * (0.05 + r * 0.125),
      ]);

  // Check geometry once before accepting a document change.
  fit(
    from,
    from.map(() => [0, 0]),
    0.001,
  );
  function raw(x: number, y: number) {
    const s = x >= 0 ? 1 : -1,
      m = moves(x / 30, y / 30),
      tx = s * unit * m.slide_x,
      ty = -unit * m.slide_y;
    const deltas = from.map((_, j) => {
      if (j >= 24) return [tx, ty];
      const k = "c" + String(s > 0 ? j : (24 - j) % 24).padStart(2, "0");
      return [tx + unit * s * m[k + "_x"], ty - unit * m[k + "_y"]];
    });
    let field: ReturnType<typeof fit> | undefined;
    const buf = new Float64Array(2);
    // LowerFaceTurn yaw leads, estimated from the eye line. Preserve mixed-pose residuals.
    const level = moves(x / 30, 0),
      fraction = Math.abs(x / 30),
      lead = 0.125 * unit * fraction;
    const shift = s * unit * (level.slide_x + level.c00_x);
    const noseShift = shift + s * lead - s * unit * level.slide_x;
    const mouthShift =
      shift +
      s *
        Math.max(
          0,
          lead - 0.15 * (eyes[1].center[0] - eyes[0].center[0]) * fraction,
        ) -
      s * unit * (level.slide_x + level.mouth_lead);

    return (f: Feature, xy: Float32Array) => {
      const a = new Float32Array(xy.length),
        side = f.side === "left" ? 1 : -1,
        lab = side === s ? "far_" : "near_";
      const brow = f.role === "brow",
        mouth = f.role === "mouth",
        eye = ["eye", "iris", "lash", "lash_closed", "lash_smile"].includes(
          f.role,
        );
      const box = eye ? eyes.find((e) => e.side === f.side)! : f,
        lash = t.features.find((e) => e.side === f.side && e.role === "lash");
      let [cx, cy] = box.center;
      if (eye && lash) {
        cx = lash.center[0];
        cy = (lash.center[1] + lash.ry + cy - box.ry) / 2;
      }
      const key = mouth ? "mouth" : lab + (brow ? "brow" : "eye"),
        A = mouth ? "mA" : lab + "eA",
        tilt = (s * m[lab + "brow_tilt"] * Math.PI) / 180;
      for (let i = 0; i < xy.length; i += 2) {
        const X = xy[i],
          Y = xy[i + 1];
        let dx: number, dy: number;
        if (brow || eye || mouth) {
          const u = X - cx,
            v = cy - Y,
            h = 1 - Math.min(1, (u / box.rx) ** 2);
          dx = tx + unit * s * m[key + "_lead"];
          dy = ty - unit * m[key + "_dy"];
          if (brow) {
            const w = u * (1 + m[lab + "brow_w"]);
            dx += w * Math.cos(tilt) - v * Math.sin(tilt) - u;
            dy -=
              w * Math.sin(tilt) +
              v * (Math.cos(tilt) - 1) -
              unit * m[lab + "brow_arch"] * h;
          } else {
            dx +=
              m[A + "00"] * u +
              s *
                (mouth
                  ? Math.max(-0.22, Math.min(0.22, m.mA01 - level.mA01))
                  : m[A + "01"]) *
                v;
            dy -=
              s * m[A + "10"] * u +
              m[A + "11"] * v +
              (mouth ? unit * m.mouth_curve * h : 0);
          }
        } else [dx, dy] = (field ??= fit(from, deltas, 0.001))(X, Y, buf);
        if (f.role === "nose") dx += noseShift;
        if (mouth) dx += mouthShift;
        a[i] = X + strength * dx;
        a[i + 1] = Y + strength * dy;
      }

      return a;
    };
  }
  // Mirror interpolation around the forward direction, with vanishing band at rest.
  return (x: number, y: number) => {
    const band = Math.min(2, Math.abs(y));
    if (!band || Math.abs(x) >= band) return raw(x, y);
    const a = raw(-band, y),
      b = raw(band, y),
      w = (x + band) / (2 * band);
    return (f: Feature, xy: Float32Array) => {
      const l = a(f, xy),
        r = b(f, xy);
      for (let i = 0; i < l.length; i++) l[i] = l[i] * (1 - w) + r[i] * w;
      return l;
    };
  };
}
