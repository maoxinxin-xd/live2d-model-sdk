import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, mkdtemp, readFile, writeFile, stat } from "node:fs/promises";
import { delimiter, resolve, join } from "node:path";
import type { Output } from "./index.ts";
export async function save(dir: string, { files, report }: Output) {
  await mkdir(dir, { recursive: true });
  for (const [file, data] of Object.entries(files))
    await writeFile(join(dir, file), data);
  await writeFile(join(dir, "report.json"), JSON.stringify(report, null, 2));
}
// Trusted, externally provisioned runtime only. No installer, no conversion of baked MOC3.
export async function projectFromPsd(
  psd: Uint8Array,
  options: { engineDir: string; outputDir: string; signal?: AbortSignal },
) {
  const root = resolve(options.engineDir),
    parent = resolve(options.outputDir);
  await mkdir(parent, { recursive: true });
  const work = await mkdtemp(join(parent, "project-"));
  const input = join(work, "character.psd"),
    output = join(work, "model"),
    home = join(work, "home");
  await mkdir(home);
  await mkdir(output);
  await writeFile(input, psd);
  const java = join(
    root,
    "runtime/bin",
    process.platform === "win32" ? "java.exe" : "java",
  );
  const cp = [
    join(root, "app/psd2live-headless.jar"),
    join(root, "modules", "*"),
  ].join(delimiter);
  const { stdout, stderr } = await promisify(execFile)(
    java,
    [
      "-Duser.home=" + home,
      "-Djava.io.tmpdir=" + home,
      "-Djava.awt.headless=true",
      "--enable-native-access=ALL-UNNAMED",
      "-cp",
      cp,
      "io.github.psd2live.HeadlessMainKt",
      "--input",
      input,
      "--output",
      output,
      "--atlas",
      "2048",
      "--no-see-through",
      "--lang",
      "en",
    ],
    {
      cwd: work,
      env: { ...process.env, HOME: home },
      timeout: 300000,
      signal: options.signal,
      maxBuffer: 4194304,
    },
  );
  await writeFile(join(work, "run.log"), stdout + stderr);
  const cmo = join(output, "character.cmo3"),
    moc = join(output, "character.moc3");
  if (
    !(await stat(cmo)).size ||
    (await readFile(moc)).toString("ascii", 0, 4) !== "MOC3"
  )
    throw Error("INVALID_PROJECT");
  return { output, cmo, moc };
}
