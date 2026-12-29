import {transform} from "lightningcss";
import {minify} from "rolldown/experimental";

export function minifyCSS(source) {
  return transform({filename:"style.css",code:Buffer.from(source),minify:true}).code.toString();
}

export async function minifyScript(source) {
  const result=await minify("script.js",source,{module:false});
  if(result.errors?.length) throw new Error(result.errors[0].message);
  return result.code;
}
