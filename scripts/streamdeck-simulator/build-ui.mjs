import {readFile} from "node:fs/promises";
import {basename, dirname} from "node:path";
import {build} from "vite";

// Both the simulator and its host page must work offline, including file://.
const licenses = await Promise.all(["react", "@react-spectrum/s2"].map(name =>
  readFile(new URL("LICENSE", import.meta.resolve(name + "/package.json")), "utf8")));

export function buildUI(entry, outfile, {plugins = [], define, banner = "", watch = null} = {}) {
  return build({
    // Match the production React runtime even when Vitest builds with NODE_ENV=test.
    oxc:{decorator:{legacy:true},jsx:{development:false}},configFile:false,publicDir:false,logLevel:"warn",
    define:{"process.env.NODE_ENV":'"production"',...define},
    build:{
      outDir:dirname(outfile),emptyOutDir:false,target:"es2022",watch,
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

// Use the normal offline build and the existing authenticated simulator host.
// A second dev server would need its own origin and CSP exceptions.
export async function watchUIBundle(entry, outfile, assets, reload) {
  const firstBuild = Promise.withResolvers();
  const changed = new Set();
  let ready = false;
  const watcher = await buildUI(entry, outfile, {
    watch:{buildDelay:100},
    plugins:[{
      name:"simulator-static-assets",
      watchChange(path) {
        changed.add(path);
      },
      buildStart() {
        for (const file of assets) this.addWatchFile(file);
      }
    }]
  });
  watcher.on("event", async event => {
    // Vite reports build errors and closes the Rolldown result itself.
    if (event.code === "ERROR") {
      if (!ready) firstBuild.reject(event.error);
      return;
    }
    if (event.code !== "BUNDLE_END") return;
    const files = Array.from(changed);
    changed.clear();
    if (!ready) {
      ready = true;
      firstBuild.resolve();
      return;
    }
    try { await reload(files); }
    catch (error) { console.error(error); }
  });
  return {ready:firstBuild.promise, close:() => watcher.close()};
}
