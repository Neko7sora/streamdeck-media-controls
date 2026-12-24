import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const plugin = "dev.n7s.media-controls.sdPlugin";
const noIcue = process.argv.includes("--no-icue");
const directory = noIcue ? resolve("dist/no-icue", plugin) : resolve("dist", plugin);
const target = resolve(directory, "native");
if (noIcue) rmSync(directory, { recursive: true, force: true });

if (process.platform === "darwin") {
  mkdirSync(target,{recursive:true});
  for(const file of ["media-info.mjs","media.js"]) copyFileSync(resolve("app/native/macos",file),resolve(target,file));
  console.log("macOS automation helper copied into plugin bundle.");
  process.exit(0);
}
if (process.platform !== "win32") {
  console.error("Native helper must be built on Windows. Use a Windows x64 terminal.");
  process.exit(1);
}

const project = resolve("app/native/media-keys");
execFileSync("cargo", ["build", "--locked", "--release", "--manifest-path", resolve(project, "Cargo.toml")], {
  stdio: "inherit",
  windowsHide: true
});
const source = resolve(project, "target/release/media-keys.exe");
if (!existsSync(source)) throw new Error(`Native binary missing: ${source}`);
mkdirSync(target, { recursive: true });
copyFileSync(source, resolve(target, "media-keys.exe"));

const infoProject = resolve("app/native/media-info");
execFileSync("cargo", ["build", "--locked", "--release", "--manifest-path", resolve(infoProject, "Cargo.toml")], {
  stdio: "inherit", windowsHide: true
});
const infoSource = resolve(infoProject, "target/release/media-info.exe");
if (!existsSync(infoSource)) throw new Error(`Media-info binary missing: ${infoSource}`);
copyFileSync(infoSource, resolve(target, "media-info.exe"));
console.log("Media-key and GSMTC metadata helpers copied into plugin bundle.");
