const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const tauriConfigPath = path.join(projectRoot, "src-tauri", "tauri.conf.json");
const packagePath = path.join(projectRoot, "package.json");
const packageLockPath = path.join(projectRoot, "package-lock.json");
const cargoPath = path.join(projectRoot, "src-tauri", "Cargo.toml");
const part = process.argv[2] || "patch";

if (!new Set(["patch", "minor", "major"]).has(part)) {
  throw new Error("Usa patch, minor o major.");
}

const tauriConfig = JSON.parse(fs.readFileSync(tauriConfigPath, "utf8"));
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(tauriConfig.version);
if (!match) throw new Error(`Versión inválida: ${tauriConfig.version}`);

let [major, minor, patch] = match.slice(1).map(Number);
if (part === "major") { major += 1; minor = 0; patch = 0; }
if (part === "minor") { minor += 1; patch = 0; }
if (part === "patch") patch += 1;
const nextVersion = `${major}.${minor}.${patch}`;

tauriConfig.version = nextVersion;
fs.writeFileSync(tauriConfigPath, `${JSON.stringify(tauriConfig, null, 2)}\n`);

const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
packageJson.version = nextVersion;
fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

const packageLock = JSON.parse(fs.readFileSync(packageLockPath, "utf8"));
packageLock.version = nextVersion;
if (packageLock.packages?.[""]) packageLock.packages[""].version = nextVersion;
fs.writeFileSync(packageLockPath, `${JSON.stringify(packageLock, null, 2)}\n`);

const cargo = fs.readFileSync(cargoPath, "utf8");
const updatedCargo = cargo.replace(
  /(\[package\][\s\S]*?\nversion\s*=\s*")[^"]+("\s*\n)/,
  `$1${nextVersion}$2`,
);
if (updatedCargo === cargo) throw new Error("No se encontró la versión del paquete Rust.");
fs.writeFileSync(cargoPath, updatedCargo);

console.log(`Wallet Segura: ${match[0]} → ${nextVersion}`);
