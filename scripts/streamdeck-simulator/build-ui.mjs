import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {build} from "vite";
import {basename,dirname} from "node:path";

// Both the simulator and its host page must work offline, including file://.
const licenses = await Promise.all(["react", "@react-spectrum/s2"].map(name =>
  readFile(join(import.meta.dirname, "../../node_modules", name, "LICENSE"), "utf8")));

export function buildUI(entry, outfile, {plugins = [], define, banner = ""} = {}) {
  return build({
    oxc:{decorator:{legacy:true}},configFile:false,publicDir:false,logLevel:"warn",
    define:{"process.env.NODE_ENV":'"production"',...define},
    build:{
      outDir:dirname(outfile),emptyOutDir:false,target:"es2022",
      lib:{entry,formats:["iife"],name:"DeckUI",fileName:()=>basename(outfile),cssFileName:basename(outfile,".js")},
      rolldownOptions:{output:{banner:banner + "/*!\n" + licenses.join("\n") + "\n*/"}}
    },
    plugins:[{
      name:"offline-fonts",
      load(id) {
        // S2's Fonts component preloads Typekit scripts for Japanese locales.
        if(id.endsWith("/@react-spectrum/s2/dist/private/Fonts.mjs")) return "export function Fonts() { return null; }";
      }
    }, ...plugins]
  });
}
