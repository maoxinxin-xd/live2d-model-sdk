import fs from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { robot } from "../examples/fixtures.ts";
const cwd = fs.mkdtempSync(join(os.tmpdir(), "sdk-consumer-"));
try {
  const run = (file, args) =>
    execFileSync(file, args, { cwd, stdio: "inherit" });
  fs.writeFileSync(join(cwd, "package.json"), "{}");
  fs.mkdirSync(join(cwd, "layers"));
  for (const l of robot())
    fs.writeFileSync(join(cwd, "layers", l.role + ".png"), l.png);
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    resolve("artifacts/live2d-model-sdk-0.1.0.tgz"),
  ]);
  const root = join(cwd, "node_modules/live2d-model-sdk");
  const manifest = JSON.parse(fs.readFileSync(join(root, "package.json")));
  assert.equal(manifest.version, "0.1.0");
  assert.equal(manifest.license, "MIT");
  for (const file of [
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "docs/IKI-LICENSE",
    "vendor/stretchy/LICENSE",
  ]) {
    assert.deepEqual(fs.readFileSync(join(root, file)), fs.readFileSync(file));
  }
  for (const entry of Object.values(manifest.exports))
    for (const n of [entry.import, entry.types])
      assert(fs.statSync(join(root, n)).size > 0);
  for (const name of fs
    .readdirSync(join(root, "dist"))
    .filter((n) => n.endsWith(".d.ts"))) {
    const s = fs.readFileSync(join(root, "dist", name), "utf8");
    for (const [, stem] of s.matchAll(/from "[.][/]([a-z-]+)[.]js"/g))
      assert(fs.existsSync(join(root, "dist", stem + ".d.ts")));
  }
  fs.copyFileSync(
    join(root, "examples/consumer.mjs"),
    join(cwd, "consumer.mjs"),
  );
  run(process.execPath, ["consumer.mjs"]);
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
