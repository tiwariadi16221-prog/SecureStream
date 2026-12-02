const { spawn } = require("child_process");
const path = require("path");

const mode = process.argv[2] === "start" ? "start" : "dev";
const rootDir = path.resolve(__dirname, "..");

const mediaProc = spawn(process.execPath, [path.join(rootDir, "media-server", "index.js")], {
  cwd: rootDir,
  stdio: "inherit",
});

const nextBin = require.resolve("next/dist/bin/next");
const nextProc = spawn(process.execPath, [nextBin, mode], {
  cwd: rootDir,
  stdio: "inherit",
});

function shutdown() {
  if (!mediaProc.killed) mediaProc.kill("SIGTERM");
  if (!nextProc.killed) nextProc.kill("SIGTERM");
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

mediaProc.on("exit", (code) => {
  console.log(`[start-all] media-server exited (${code})`);
});
nextProc.on("exit", (code) => {
  console.log(`[start-all] next exited (${code})`);
  shutdown();
});
