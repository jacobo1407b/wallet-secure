const { spawnSync } = require("node:child_process");
const path = require("node:path");

const args = process.argv.slice(2);
const projectRoot = path.resolve(__dirname, "..");

if (args[0] === "build") {
  const bump = spawnSync(process.execPath, [path.join(__dirname, "bump-version.cjs"), "patch"], {
    cwd: projectRoot,
    stdio: "inherit",
  });
  if (bump.status !== 0) process.exit(bump.status ?? 1);
}

const cli = spawnSync(
  process.execPath,
  [path.join(projectRoot, "node_modules", "@tauri-apps", "cli", "tauri.js"), ...args],
  { cwd: projectRoot, stdio: "inherit" },
);
process.exit(cli.status ?? 1);
