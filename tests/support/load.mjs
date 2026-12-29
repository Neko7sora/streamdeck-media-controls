import {build} from "rolldown";
import {mkdir,mkdtemp,rm} from "node:fs/promises";
import {fileURLToPath,pathToFileURL} from "node:url";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};
const root=fileURLToPath(new URL("../../",import.meta.url));
// Resolve test doubles before Node built-ins and external packages.
export function mockModules(modules) {
  return {
    name:"test-modules",
    resolveId(id) {
      const key=id.startsWith(".") ? id.split("/").at(-1) : id;
      if(Object.hasOwn(modules,key)) return "\0mock:"+key;
    },
    load(id) {
      if(id.startsWith("\0mock:")) return modules[id.slice(6)];
    }
  };
}

export async function load(name,plugins=[],define={}) {
  const parent=fileURLToPath(new URL("../.generated/",import.meta.url));
  await mkdir(parent,{recursive:true});
  const dir=await mkdtemp(parent+"test-");
  const output=dir+"/module.mjs";
  try {
    await build({input:`app/src/${name}.ts`,cwd:root,platform:"node",
      output:{file:output,format:"esm",codeSplitting:false},
      transform:{define,decorator:{legacy:true},target:`node${manifest.Nodejs.Version}`},
      plugins:[...plugins,{name:"external-packages",resolveId(id,importer){
        if(importer && !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("\0"))
          return {id,external:true};
      }}]});
    return await import(pathToFileURL(output));
  } finally {await rm(dir,{recursive:true,force:true});}
}
