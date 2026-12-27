"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// VS Code loads this file from a separate development extension. The extension
// under test must come from the installed VSIX, never from the source tree.
exports.run = async () => {
  const vscode = require("vscode");
  const extension = vscode.extensions.getExtension("dieci-faust.moon-fwcheck");
  assert.ok(extension, "VSIX was not discovered by the extension host");
  const installed = fs.realpathSync.native(extension.extensionPath);
  assert.equal(path.dirname(installed), fs.realpathSync.native(process.env.FWCHECK_EXTENSIONS));
  // Rebuilding dist without repackaging leaves a VSIX with the same version.
  // Verify the files discovered by this host against the tested build.
  const build = process.env.FWCHECK_BUILD;
  const expected = JSON.parse(fs.readFileSync(path.join(build, "package.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(installed, "package.json"), "utf8"));
  delete manifest.__metadata; // Added by the VS Code installer.
  assert.deepEqual(manifest, expected, "Installed manifest is stale. Rebuild the VSIX.");
  for (const file of expected.files) {
    const actual = fs.readFileSync(path.join(installed, file));
    assert.ok(actual.equals(fs.readFileSync(path.join(build, file))), `Installed ${file} differs. Rebuild the VSIX.`);
  }
  await require("./host.cjs").run();
  fs.writeFileSync(process.env.FWCHECK_SUCCESS, vscode.version);
};

async function main() {
  const { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath } =
    require("@vscode/test-electron");
  const build = path.resolve(__dirname, "../_build");
  const vsix = path.join(build, "moon-fwcheck.vsix");
  fs.accessSync(vsix);
  // Deep Windows checkouts can put VS Code's TextMate worker beyond MAX_PATH.
  const cacheRoot = process.platform === "win32" && process.env.RUNNER_TEMP || build;
  const executable = process.env.VSCODE_EXECUTABLE_PATH || await downloadAndUnzipVSCode({
    version: "1.151.1", cachePath: path.join(cacheRoot, "vscode-test"), timeout: 60000,
  });
  const cli = resolveCliPathFromVSCodeExecutablePath(executable);
  // The default macOS TMPDIR can exhaust the Unix socket path limit
  // when VS Code creates its main IPC socket inside the test profile.
  // Use the same native resolution as the report reader. Windows TEMP
  // can contain an 8.3 alias that the JS version of realpathSync preserves.
  const parent = fs.realpathSync.native(process.platform === "darwin" ? "/tmp" : os.tmpdir());
  const temp = fs.mkdtempSync(path.join(parent, "fwcheck-host-"));
  try {
    const runner = path.join(temp, "runner");
    const workspace = path.join(temp, "workspace");
    const extensions = path.join(temp, "extensions");
    for (const dir of [runner, workspace, extensions]) fs.mkdirSync(dir);
    // Include both levels in the workspace watcher's initial scan. On
    // Linux, creating them in quick succession can miss the inner directory.
    const watchDir = path.join(workspace, "别名 # 5", "local");
    fs.mkdirSync(watchDir, { recursive: true });
    const replay = ["before.v4", "after.v4", "packets.json", "compare.sarif", "analysis.sarif",
      "merged.sarif", "replay.json"];
    const policy = [...replay, "policy.json", "requirements.json", "projection.json",
      "before.verify.json", "after.verify.json"];
    const regressions = [...policy, "regressions.json", "selection.json",
      ...replay.map(name => path.join("regression", name))];
    const capture = ["capture.json", "packets.json"];
    for (const batch of ["batch-01", "batch-02", "batch-03"]) {
      const ext = batch === "batch-03" ? ".v6" : ".v4";
      capture.push(...replay.map(name => path.join(batch, name.replace(".v4", ext))));
    }
    for (const [source, folder, files] of [
      ["replay-demo", "双版 # 1", replay], ["policy-demo", "策略 # 2", policy],
      ["capture-demo", "记录 # 3", capture], ["regressions-demo", "回归 # 4", regressions],
    ]) {
      const demo = path.resolve(__dirname, "../../_build", source);
      const bundle = path.join(workspace, folder);
      for (const name of files) {
        const dest = path.join(bundle, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(demo, name), dest);
      }
    }
    fs.writeFileSync(path.join(runner, "package.json"), JSON.stringify({
      publisher: "local", name: "fwcheck-test-runner", version: "0.0.1",
      engines: { vscode: "^1.96.0" }, main: "./run.cjs", activationEvents: [],
    }));
    fs.copyFileSync(__filename, path.join(runner, "run.cjs"));
    fs.copyFileSync(path.join(__dirname, "host.cjs"), path.join(runner, "host.cjs"));
    const env = {
      ...process.env, FWCHECK_EXTENSIONS: extensions, FWCHECK_TEST_WORKSPACE: workspace,
      FWCHECK_BUILD: path.resolve(__dirname, ".."), FWCHECK_WATCH_DIR: watchDir,
    };
    for (const key of ["ELECTRON_RUN_AS_NODE", "VSCODE_IPC_HOOK_CLI", "VSCODE_PORTABLE", "VSCODE_APPDATA"]) {
      delete env[key];
    }
    const profile = mode => [`--user-data-dir=${path.join(temp, mode + "-data")}`, `--extensions-dir=${extensions}`];
    const options = { env, stdio: "inherit", windowsHide: true, timeout: 90000, killSignal: "SIGKILL" };
    const install = [...profile("workspace"), "--install-extension", vsix, "--force"];
    if (process.platform === "win32") {
      // code.cmd needs cmd.exe. Quoted environment variables keep paths with spaces intact.
      const cliEnv = { ...env };
      const args = [cli, ...install].map((value, i) => {
        cliEnv[`FWCHECK_ARG_${i}`] = value;
        return `"%FWCHECK_ARG_${i}%"`;
      });
      execFileSync(env.ComSpec || "cmd.exe", ["/d", "/v:off", "/s", "/c", `"${args.join(" ")}"`],
        { ...options, env: cliEnv, windowsVerbatimArguments: true });
    } else {
      execFileSync(cli, install, options);
    }
    // Use separate profiles to keep the empty window free of restored editors.
    for (const mode of ["empty", "workspace"]) {
      const marker = path.join(temp, "passed-" + mode);
      execFileSync(executable, [
        ...(mode === "empty" ? [] : [workspace]), ...profile(mode),
        "--disable-updates", "--disable-telemetry", "--disable-workspace-trust",
        "--skip-welcome", "--skip-release-notes", "--disable-gpu",
        ...(process.platform === "linux" && process.env.CI ? ["--no-sandbox"] : []),
        `--extensionDevelopmentPath=${runner}`, `--extensionTestsPath=${path.join(runner, "run.cjs")}`,
      ], { ...options, env: { ...env, FWCHECK_SUCCESS: marker, FWCHECK_WINDOW: mode } });
      assert.ok(fs.existsSync(marker), "VS Code exited without completing " + mode + " tests");
      console.log(`PASS installed VSIX in VS Code ${fs.readFileSync(marker, "utf8")} (${mode})`);
    }
  } finally {
    assert.equal(path.dirname(fs.realpathSync.native(temp)), parent);
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}

if (require.main === module) main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
