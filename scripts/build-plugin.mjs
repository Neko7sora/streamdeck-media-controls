import {build,context,transform} from "esbuild";
import {cpSync,readdirSync,mkdirSync,readFileSync,existsSync,rmSync,writeFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {createRequire} from "node:module";
import {buildLocales} from "./build-locales.mjs";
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
const localeData=await buildLocales({noIcueDirectory:noIcue?root:undefined});
function copyAssets() {
  const files=["manifest.json","imgs","layouts"];
  if(!noIcue) files.push("ui");
  for(const file of files) {
    cpSync(resolve(source,file),resolve(root,file),{recursive:true});
  }
}
if(!watch) copyAssets();
if(noIcue) {
  const html=readFileSync(resolve(source,"ui/settings.html"),"utf8");
  const settingsHtml=html.replace(/^[ \t]*<!-- iCUE settings -->[\s\S]*?<!-- End iCUE settings -->\r?\n/m,"");
  if(settingsHtml===html) throw new Error("Could not find the iCUE settings section to exclude.");
  writeFileSync(resolve(root,"ui/settings.html"),settingsHtml);
  const settings=await transform(readFileSync(resolve(source,"ui/settings.js"),"utf8"),{define,format:"iife",minify:true});
  writeFileSync(resolve(root,"ui/settings.js"),settings.code);
  const css=readFileSync(resolve(source,"ui/settings.css"),"utf8");
  const styles=css.replace(/^#icue-toggle-row\s*\{[^}]*\}\r?\n/m,"");
  writeFileSync(resolve(root,"ui/settings.css"),(await transform(styles,{loader:"css",minify:true})).code);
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
  await build({
    entryPoints:[require.resolve("sharp")],outfile:resolve(sharpDir,"index.cjs"),
    platform:"node",target:`node${manifest.Nodejs.Version}`,format:"cjs",
    bundle:true,minify:true,external:["@img/sharp-*"],
    plugins:[{name:"sharp-prebuilt",setup(builder) {
      // Avoid globbing sharp's optional local source builds. Only ship prebuilt @img binaries.
      builder.onLoad({filter:/[/\\]sharp[/\\]dist[/\\]sharp\.cjs$/},({path})=>({
        contents:readFileSync(path,"utf8").replace(/require\(`\.\.\/src\/build\/Release\/[^`]+`\)/g,"undefined")
      }));
    }}],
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
// Bundled CommonJS dependencies (including ws) still require Node built-ins.
const options={entryPoints:["app/src/plugin.ts"],bundle:true,platform:"node",format:"esm",target:`node${manifest.Nodejs.Version}`,banner:{js:'import { createRequire as createBundleRequire } from "node:module"; const require = createBundleRequire(import.meta.url);'},external:["sharp"],define,minify:noIcue,plugins:localeData?[localeData]:[],outfile:resolve(root,"bin/plugin.js")};
if(watch) {
  options.plugins.push({name:"plugin-assets",setup(builder) {
    builder.onStart(copyAssets);
    builder.onLoad({filter:/[\\/]src[\\/]plugin\.ts$/},()=>({
      watchFiles:readdirSync(source,{recursive:true,withFileTypes:true})
        .filter(entry=>entry.isFile()).map(entry=>resolve(entry.parentPath,entry.name)),
      watchDirs:[source,...["imgs","imgs/actions","layouts","ui"].map(dir=>resolve(source,dir))]
    }));
  }});
  const ctx=await context(options);
  await ctx.watch();
}
else await build(options);
if(noIcue) checkNoIcue(root);
console.log(`Plugin built at ${root}; ${copied.size} image runtime packages included.`);
