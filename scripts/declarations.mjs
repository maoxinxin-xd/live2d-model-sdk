import fs from "node:fs";
fs.mkdirSync("artifacts", { recursive: true });
for (const name of fs.readdirSync("dist").filter((n) => n.endsWith(".d.ts"))) {
  const path = "dist/" + name;
  const declarations = fs.readFileSync(path, "utf8").replaceAll('.ts"', '.js"');
  if (declarations.includes("node_modules/"))
    throw Error("nonportable type " + name);
  fs.writeFileSync(path, declarations);
}
