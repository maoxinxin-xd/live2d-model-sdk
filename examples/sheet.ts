// CPU diagnostic sheet from Doki's decoded mesh data. Fixture masks are earlier in draw order.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { encode, decode } from "fast-png";
import { parseMoc3Document } from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-reader.ts";
import { moc3DocumentToProgram } from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-to-program.ts";
const rows = existsSync("out/custom-8/model.moc3")
  ? ["custom-8", "robot-6"]
  : ["robot-6"];
const width = 1200,
  height = 300 * rows.length,
  data = new Uint8Array(width * height * 4).fill(255);
const poses: Record<string, number>[] = [
  {},
  { ParamEyeLOpen: 0, ParamEyeROpen: 0 },
  { ParamMouthOpenY: 1 },
  { ParamAngleX: 30 },
  {
    ParamAngleX: -18,
    ParamEyeBallX: 0.8,
    ParamEyeLOpen: 0.44,
    ParamMouthOpenY: 0.7,
    ParamMouthForm: -0.8,
  },
];
for (const [row, name] of rows.entries()) {
  const read = (n: string) => readFileSync("out/" + name + "/" + n),
    files = JSON.parse(read("model.model3.json").toString()).FileReferences;
  const doc = parseMoc3Document(Uint8Array.from(read(files.Moc)).buffer),
    tex = decode(read(files.Textures[0])),
    pars = moc3DocumentToProgram(doc).parameters;
  const aspect = doc.canvas.canvasWidth / doc.canvas.canvasHeight;
  for (const [col, state] of poses.entries()) {
    const draws = moc3DocumentToProgram(doc, {
        getParamByIndex: (i) => state[pars[i].id] ?? pars[i].defaultValue,
      }).drawables,
      cache: Uint8Array[] = [];
    const w = Math.min(230, 290 * aspect),
      h = w / aspect;
    for (const d of draws) {
      const alpha = new Uint8Array(240 * 300);
      cache.push(alpha);
      const { positions: p, indices: idx, uvs: uv } = d;
      for (let k = 0; k < idx.length; k += 3) {
        const a = idx[k] * 2,
          b = idx[k + 1] * 2,
          c = idx[k + 2] * 2,
          X = (j: number) => 120 + (w * p[j]) / 2,
          Y = (j: number) => 150 - (h * p[j + 1]) / 2,
          x0 = X(a),
          y0 = Y(a),
          dx = X(b) - x0,
          dy = Y(b) - y0,
          ex = X(c) - x0,
          ey = Y(c) - y0,
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-8) continue;
        for (
          let y = Math.max(0, Math.floor(Math.min(y0, Y(b), Y(c))));
          y < Math.min(300, Math.max(y0, Y(b), Y(c)));
          y++
        )
          for (
            let x = Math.max(0, Math.floor(Math.min(x0, X(b), X(c))));
            x < Math.min(240, Math.max(x0, X(b), X(c)));
            x++
          ) {
            const u = ((x + 0.5 - x0) * ey - (y + 0.5 - y0) * ex) / det,
              v = ((y + 0.5 - y0) * dx - (x + 0.5 - x0) * dy) / det,
              t = 1 - u - v;
            if (u < 0 || v < 0 || t < 0) continue;
            const s =
                4 *
                (tex.width *
                  Math.floor(
                    tex.height *
                      (uv[a + 1] * t + uv[b + 1] * u + uv[c + 1] * v),
                  ) +
                  Math.floor(tex.width * (uv[a] * t + uv[b] * u + uv[c] * v))),
              i = y * 240 + x,
              q = ((row * 300 + y) * width + col * 240 + x) * 4;
            const mask = d.maskIndices.length
                ? Math.max(...d.maskIndices.map((m) => cache[m][i])) / 255
                : 1,
              opacity = ((d.opacity * tex.data[s + 3]) / 255) * mask;
            alpha[i] = opacity * 255;
            for (let l = 0; l < 3; l++)
              data[q + l] = Math.round(
                tex.data[s + l] * opacity + data[q + l] * (1 - opacity),
              );
          }
      }
    }
  }
}
writeFileSync("out/poses.png", encode({ width, height, data, channels: 4 }));
