const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "www");
const iconSource = path.join(root, "assets", "vk-mlyn-icon.png");

async function main() {
  if (!fs.existsSync(iconSource)) throw new Error("Official VK Mlyn icon is missing: " + iconSource);

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  for (const file of ["index.html", "manifest.webmanifest", "sw.js"]) {
    fs.copyFileSync(path.join(root, file), path.join(out, file));
  }

  const assetsDir = path.join(out, "assets");
  const iconsDir = path.join(out, "icons");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(iconsDir, { recursive: true });
  fs.copyFileSync(iconSource, path.join(assetsDir, "vk-mlyn-icon.png"));

  await sharp(iconSource).resize(192, 192, { fit: "fill" }).png({ compressionLevel: 9 }).toFile(path.join(iconsDir, "icon-192.png"));
  await sharp(iconSource).resize(512, 512, { fit: "fill" }).png({ compressionLevel: 9 }).toFile(path.join(iconsDir, "icon-512.png"));

  const esbuildBin = path.join(root, "node_modules", ".bin", "esbuild");
  cp.execFileSync(esbuildBin, [
    path.join(root, "native.js"),
    "--bundle",
    "--format=esm",
    "--target=es2020",
    "--outfile=" + path.join(out, "native.js")
  ], { stdio: "inherit" });

  console.log("Web assets and official VK Mlyn icons prepared in www/");
}

main().catch((error) => {
  console.error("Web branding build failed:", error);
  process.exit(1);
});
