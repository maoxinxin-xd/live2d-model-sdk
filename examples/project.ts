import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { projectFromPsd } from "../src/node.ts";
const engineDir = process.env.PSD2LIVE_HOME;
if (!engineDir) throw Error("Set PSD2LIVE_HOME to external engine directory");
const input = process.argv[2];
if (!input) throw Error("Pass the path to a layered PSD");
const psd = await readFile(input);
const start = performance.now();
const result = await projectFromPsd(psd, {
  engineDir,
  outputDir: "out/psd2live",
});
const b = await readFile(result.moc);
console.log({
  result,
  ms: performance.now() - start,
  bytes: b.length,
  sha256: createHash("sha256").update(b).digest("hex"),
});
