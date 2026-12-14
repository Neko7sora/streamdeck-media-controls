import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {build} from "esbuild";

// Both the simulator and its host page must work offline, including file://.
const licenses = await Promise.all(["react", "@react-spectrum/s2"].map(name =>
  readFile(join(import.meta.dirname, "../../node_modules", name, "LICENSE"), "utf8")));

export function buildUI(entry, outfile, {plugins = [], define, banner = ""} = {}) {
  return build({
    entryPoints:[entry], outfile, platform:"browser", format:"iife", bundle:true,
    target:"es2022", minify:true, jsx:"automatic", define,
    banner:{js:banner + "/*!\n" + licenses.join("\n") + "\n*/"},
    plugins:[{
      name:"offline-fonts",
      setup(builder) {
        // S2's Fonts component preloads Typekit scripts for Japanese locales.
        builder.onLoad({filter:/[\\/]@react-spectrum[\\/]s2[\\/]dist[\\/]private[\\/]Fonts\.mjs$/},
          () => ({contents:"export function Fonts() { return null; }"}));
      }
    }, ...plugins]
  });
}
