const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "www");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const file of ["index.html", "manifest.webmanifest", "sw.js"]) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}

const esbuildBin = path.join(root, "node_modules", ".bin", "esbuild");
cp.execFileSync(esbuildBin, [
  path.join(root, "native.js"),
  "--bundle",
  "--format=esm",
  "--target=es2020",
  "--outfile=" + path.join(out, "native.js")
], { stdio: "inherit" });

console.log("Web assets prepared in www/");
