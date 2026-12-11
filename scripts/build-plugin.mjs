import {build,context,transform} from "esbuild";
import {cpSync,mkdirSync,readFileSync,existsSync,rmSync,writeFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {createRequire} from "node:module";
import {buildLocales} from "./build-locales.mjs";
import {buildNotices} from "./build-notices.mjs";
import {checkNoIcue} from "./check-no-icue.mjs";
import manifest from "../dev.n7s.media-controls.sdPlugin/manifest.json" with {type:"json"};

const plugin="dev.n7s.media-controls.sdPlugin";
const noIcue=process.argv.includes("--no-icue");
const watch=process.argv.includes("--watch");
if(noIcue&&watch) throw new Error("Use npm run build:no-icue to rebuild the iCUE-free plugin.");
const source=resolve(plugin),root=noIcue?resolve("dist/no-icue",plugin):source;
const define={__INCLUDE_ICUE__:String(!noIcue)};
if(noIcue) mkdirSync(resolve(root,"ui"),{recursive:true});
const localeData=await buildLocales({noIcueDirectory:noIcue?root:undefined});
if(noIcue) {
  for(const file of ["manifest.json","imgs","layouts"]) {
    cpSync(resolve(source,file),resolve(root,file),{recursive:true});
  }
  const html=readFileSync(resolve(source,"ui/settings.html"),"utf8");
  const settingsHtml=html.replace(/^[ \t]*<!-- iCUE settings -->[\s\S]*?<!-- End iCUE settings -->\r?\n/m,"");
  if(settingsHtml===html) throw new Error("Could not find the iCUE settings section to exclude.");
  writeFileSync(resolve(root,"ui/settings.html"),settingsHtml);
  const settings=await transform(readFileSync(resolve(source,"ui/settings.js"),"utf8"),{define,format:"iife",minifySyntax:true});
  writeFileSync(resolve(root,"ui/settings.js"),settings.code);
  const css=readFileSync(resolve(source,"ui/settings.css"),"utf8");
  writeFileSync(resolve(root,"ui/settings.css"),css.replace(/^#icue-toggle-row\s*\{[^}]*\}\r?\n/m,""));
}
// Stream Deck requires file-backed layouts with immutable rectangles.
const dialTemplate=JSON.parse(readFileSync(resolve(source,"layouts/now-playing.json"),"utf8"));
const layoutsDir=resolve(root,"bin/layouts");
mkdirSync(layoutsDir,{recursive:true});
for (let width=0; width<=72; width++) {
  if (width===40) continue;
  const layout=structuredClone(dialTemplate);
  layout.id=`now-playing-${width}`;
  const shift=width ? width-40 : -46;
  for (const item of layout.items) {
    if (item.key==="artwork") {
      item.rect[2]=Math.max(1,width);
      item.enabled=width>0;
      item.zOrder=1;
    } else if (["artist","appIcon","status"].includes(item.key)) {
      item.rect[0]+=shift;
      if (item.key!=="appIcon") item.rect[2]-=shift;
    }
  }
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
copy("sharp");
mkdirSync(resolve(root,"native"),{recursive:true});
for(const file of ["register-chrome-native-host.ps1","register-chrome-native-host-macos.mjs","chrome-native-host.mjs"]) cpSync(resolve("scripts",file),resolve(root,"native",file));
// Bundled CommonJS dependencies (including ws) still require Node built-ins.
const options={entryPoints:["src/plugin.ts"],bundle:true,platform:"node",format:"esm",target:`node${manifest.Nodejs.Version}`,banner:{js:'import { createRequire as createBundleRequire } from "node:module"; const require = createBundleRequire(import.meta.url);'},external:["sharp"],define,minifySyntax:noIcue,plugins:localeData?[localeData]:[],outfile:resolve(root,"bin/plugin.js")};
if(watch) {const ctx=await context(options);await ctx.watch();}
else await build(options);
if(noIcue) checkNoIcue(root);
console.log(`Plugin built at ${root}; ${copied.size} image runtime packages included.`);
