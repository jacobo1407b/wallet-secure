const { spawnSync } = require("node:child_process");
const path = require("node:path");

let args = process.argv.slice(2);
const projectRoot = path.resolve(__dirname, "..");

if (args[0] === "build") {
  const bumpArgument = args.find(argument => argument.startsWith("--bump="));
  const bumpPart = bumpArgument?.slice("--bump=".length) || "patch";
  args = args.filter(argument => !argument.startsWith("--bump="));
  if (bumpPart !== "none") {
    const bump = spawnSync(process.execPath, [path.join(__dirname, "bump-version.cjs"), bumpPart], {
      cwd: projectRoot,
      stdio: "inherit",
    });
    if (bump.status !== 0) process.exit(bump.status ?? 1);
  }
}

const childEnvironment = { ...process.env };
const localSigningKey = path.join(projectRoot, "enterprise", "keys", "wallet-updater.key");
if (!childEnvironment.TAURI_SIGNING_PRIVATE_KEY && !childEnvironment.TAURI_SIGNING_PRIVATE_KEY_PATH) {
  const fs = require("node:fs");
  if (fs.existsSync(localSigningKey)) {
    childEnvironment.TAURI_SIGNING_PRIVATE_KEY = fs.readFileSync(localSigningKey, "utf8").trim();
    childEnvironment.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "";
    childEnvironment.CI = "true";
  }
}

const cli = spawnSync(
  process.execPath,
  [path.join(projectRoot, "node_modules", "@tauri-apps", "cli", "tauri.js"), ...args],
  { cwd: projectRoot, stdio: "inherit", env: childEnvironment },
);
process.exit(cli.status ?? 1);
