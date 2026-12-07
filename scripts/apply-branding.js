const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const iconSource = path.join(root, "assets", "vk-mlyn-icon.png");
const resRoot = path.join(root, "android", "app", "src", "main", "res");

const densities = [
  { name: "mdpi", size: 48 },
  { name: "hdpi", size: 72 },
  { name: "xhdpi", size: 96 },
  { name: "xxhdpi", size: 144 },
  { name: "xxxhdpi", size: 192 }
];

async function writeIcon(source, output, size) {
  await sharp(source)
    .resize(size, size, { fit: "contain", background: { r: 8, g: 8, b: 10, alpha: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(output);
}

async function main() {
  if (!fs.existsSync(iconSource)) throw new Error("Official VK Mlyn icon is missing.");
  if (!fs.existsSync(path.join(root, "android", "app"))) {
    throw new Error("Android project is missing. Run npx cap add android first.");
  }

  for (const density of densities) {
    const dir = path.join(resRoot, "mipmap-" + density.name);
    fs.mkdirSync(dir, { recursive: true });
    await writeIcon(iconSource, path.join(dir, "ic_launcher.png"), density.size);
    await writeIcon(iconSource, path.join(dir, "ic_launcher_round.png"), density.size);
  }

  const adaptiveDir = path.join(resRoot, "mipmap-anydpi-v26");
  const highDensityDir = path.join(resRoot, "mipmap-xxxhdpi");
  const valuesDir = path.join(resRoot, "values");
  fs.mkdirSync(adaptiveDir, { recursive: true });
  fs.mkdirSync(valuesDir, { recursive: true });

  await writeIcon(iconSource, path.join(highDensityDir, "ic_launcher_foreground.png"), 432);

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(adaptiveDir, "ic_launcher.xml"), adaptiveXml);
  fs.writeFileSync(path.join(adaptiveDir, "ic_launcher_round.xml"), adaptiveXml);
  fs.writeFileSync(
    path.join(valuesDir, "ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#08080A</color>
</resources>
`
  );

  console.log("Applied official VK Mlyn launcher icons to Android density and adaptive resources.");
}

main().catch((error) => {
  console.error("Android branding failed:", error);
  process.exit(1);
});
