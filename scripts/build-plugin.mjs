import {sharpPrebuilt} from "./sharp-prebuilt.mjs";
import {minifyCSS} from "./minify.mjs";
import {build as bundle,watch as watchBundle} from "rolldown";
import {cpSync,readdirSync,mkdirSync,readFileSync,existsSync,rmSync,writeFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {createRequire} from "node:module";
import {buildLocales,previewLocales} from "./build-locales.mjs";
import {buildNotices} from "./build-notices.mjs";
import {checkNoIcue} from "./check-no-icue.mjs";
import {nowPlayingLayout} from "./now-playing-layout.mjs";
import manifest from "../app/src/plugin/manifest.json" with {type:"json"};

const plugin="dev.n7s.media-controls.sdPlugin";
const noIcue=process.argv.includes("--no-icue");
const watch=process.argv.includes("--watch");
if(noIcue&&watch) throw new Error("Use npm run build:no-icue to rebuild the iCUE-free plugin.");
const source=resolve("app/src/plugin"),root=resolve(noIcue?"dist/no-icue":"dist",plugin);
const define={__INCLUDE_ICUE__:String(!noIcue)};
if(noIcue) mkdirSync(resolve(root,"ui"),{recursive:true});
const localeData=watch?previewLocales():await buildLocales({noIcueDirectory:noIcue?root:undefined});
function copyAssets() {
  const files=["manifest.json","imgs","layouts"];
  if(!noIcue) files.push("ui");
  for(const file of files) {
    // The watcher emits fresh translations only after a successful build.
    cpSync(resolve(source,file),resolve(root,file),{recursive:true,
      filter:path=>!watch||path!==resolve(source,"ui/localization.js")});
  }
}
if(!watch) copyAssets();
if(noIcue) {
  const html=readFileSync(resolve(source,"ui/settings.html"),"utf8");
  const settingsHtml=html.replace(/^[ \t]*<!-- iCUE settings -->[\s\S]*?<!-- End iCUE settings -->\r?\n/m,"");
  if(settingsHtml===html) throw new Error("Could not find the iCUE settings section to exclude.");
  writeFileSync(resolve(root,"ui/settings.html"),settingsHtml);
  const settings=await bundle({input:resolve(source,"ui/settings.js"),write:false,
    transform:{define},output:{format:"iife",minify:true}});
  writeFileSync(resolve(root,"ui/settings.js"),settings.output[0].code);
  const css=readFileSync(resolve(source,"ui/settings.css"),"utf8");
  const styles=css.replace(/^#icue-toggle-row\s*\{[^}]*\}\r?\n/m,"");
  writeFileSync(resolve(root,"ui/settings.css"),minifyCSS(styles));
}
// Stream Deck requires file-backed layouts with immutable rectangles.
const layoutsDir=resolve(root,"bin/layouts");
mkdirSync(layoutsDir,{recursive:true});
for (let width=0; width<=72; width++) {
  if (width===40) continue;
  const layout=nowPlayingLayout(width);
  writeFileSync(resolve(layoutsDir,layout.id+".json"),JSON.stringify(layout));
}
buildNotices(false,{directory:root});
const require=createRequire(import.meta.url);
for(const file of ["LICENSE","LICENSE-MIT","LICENSE-APACHE"]) cpSync(resolve(file),resolve(root,file));
const runtime=resolve(root,"node_modules");
if(dirname(runtime)!==root) throw new Error("Runtime path escaped the plugin folder");
rmSync(runtime,{recursive:true,force:true});
// Preserve sharp's native module loading. Copy just its installed production graph.
const copied=new Set();
function copy(name,from=process.cwd()) {
  if(copied.has(name)) return;
  let manifest;
  try {manifest=require.resolve(`${name}/package.json`,{paths:[from]});}
  catch {manifest=resolve("node_modules",name,"package.json");if(!existsSync(manifest)) throw new Error(`Missing runtime dependency ${name}`);}
  copied.add(name);
  const dir=dirname(manifest),pkg=JSON.parse(readFileSync(manifest,"utf8"));
  mkdirSync(resolve(root,"node_modules",dirname(name)),{recursive:true});
  cpSync(dir,resolve(root,"node_modules",name),{recursive:true});
  for(const dependency of Object.keys(pkg.dependencies??{})) copy(dependency,dir);
  for(const dependency of Object.keys(pkg.optionalDependencies??{})) if(existsSync(resolve("node_modules",dependency))) copy(dependency,dir);
}
if(noIcue) {
  // Use the same CommonJS bundle for ESM imports and the package smoke test.
  const sharpDir=resolve(runtime,"sharp");
  await bundle({
    input:require.resolve("sharp"),platform:"node",transform:{target:`node${manifest.Nodejs.Version}`},
    output:{file:resolve(sharpDir,"index.cjs"),format:"cjs",minify:true},
    external:[/^@img\/sharp-/],
    plugins:[sharpPrebuilt],
  });
  const {name,version,license}=JSON.parse(readFileSync("node_modules/sharp/package.json","utf8"));
  writeFileSync(resolve(sharpDir,"package.json"),JSON.stringify({name,version,license,main:"index.cjs"}));
  copied.add(name);
  // Keep Node's package exports and shared library paths intact across the universal merge.
  const target=`${process.platform}-${process.arch}`;
  const packages=[`@img/sharp-${target}`];
  if(process.platform==="darwin") packages.push(`@img/sharp-libvips-${target}`);
  for(const pkg of packages) {
    cpSync(resolve("node_modules",pkg),resolve(runtime,pkg),{
      recursive:true,filter:file=>!file.endsWith(".h")
    });
    copied.add(pkg);
  }
} else copy("sharp");
mkdirSync(resolve(root,"native"),{recursive:true});
for(const file of ["register-chrome-native-host.ps1","register-chrome-native-host-macos.mjs","chrome-native-host.mjs"]) cpSync(resolve("scripts",file),resolve(root,"native",file));
const options={
  input:"app/src/plugin.ts",platform:"node",external:["sharp"],
  transform:{decorator:{legacy:true},target:`node${manifest.Nodejs.Version}`,define},
  output:{dir:root,entryFileNames:manifest.CodePath,format:"esm",minify:noIcue,codeSplitting:false},
  plugins:localeData?[localeData]:[]
};
if(watch) {
  options.plugins.push({name:"plugin-assets",buildStart() {
    copyAssets();
    this.addWatchFile(source);
    for(const entry of readdirSync(source,{recursive:true,withFileTypes:true}))
      this.addWatchFile(resolve(entry.parentPath,entry.name));
  }});
  const watcher=watchBundle(options);
  watcher.on("event",async event=>{
    await event.result?.close();
    if(event.code==="ERROR") console.error(event.error);
    if(event.code==="BUNDLE_END") console.log("Plugin rebuilt.");
  });
} else await bundle(options);
if(noIcue) checkNoIcue(root);
if(!watch) console.log(`Plugin built at ${root}; ${copied.size} image runtime packages included.`);
