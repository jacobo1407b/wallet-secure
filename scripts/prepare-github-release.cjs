const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const config = JSON.parse(fs.readFileSync(path.join(projectRoot, "src-tauri", "tauri.conf.json"), "utf8"));
const version = config.version;
const bundleRoot = path.join(projectRoot, "src-tauri", "target", "release", "bundle", "nsis");
const sourceInstaller = path.join(bundleRoot, `Wallet Segura_${version}_x64-setup.exe`);
const sourceSignature = `${sourceInstaller}.sig`;

for (const required of [sourceInstaller, sourceSignature]) {
  if (!fs.existsSync(required)) throw new Error(`Falta el artefacto firmado: ${required}`);
}

const releaseRoot = path.join(projectRoot, "releases", `v${version}`);
fs.mkdirSync(releaseRoot, { recursive: true });
const assetName = `wallet-segura_${version}_x64-setup.exe`;
const assetPath = path.join(releaseRoot, assetName);
const signaturePath = `${assetPath}.sig`;
fs.copyFileSync(sourceInstaller, assetPath);
fs.copyFileSync(sourceSignature, signaturePath);

const latest = {
  version,
  notes: `Actualización de Wallet Segura ${version}.`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: fs.readFileSync(sourceSignature, "utf8").trim(),
      url: `https://github.com/jacobo1407b/wallet-secure/releases/download/v${version}/${assetName}`,
    },
  },
};
fs.writeFileSync(path.join(releaseRoot, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
fs.writeFileSync(
  path.join(releaseRoot, "SUBIR-A-GITHUB.txt"),
  `Crea el tag v${version} y sube estos tres archivos como assets:\n- ${assetName}\n- ${assetName}.sig\n- latest.json\n`,
);
console.log(`Release v${version} lista en ${releaseRoot}`);
