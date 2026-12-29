// Read-only platform integration. Never changes playback or volume.
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {parseArgs} from "node:util";
import {expect} from "vitest";
const {values}=parseArgs({options:{plugin:{type:"string"}}});
const plugin=values.plugin??fileURLToPath(new URL("../../dist/dev.n7s.media-controls.sdPlugin/",import.meta.url));
const mac=process.platform==="darwin";
const helper=resolve(plugin,"native",mac?"media-info.mjs":"media-info.exe");
const child=spawn(mac?process.execPath:helper,mac?[helper]:["--watch"],{windowsHide:true});
const timer=setTimeout(()=>{child.kill();console.error("Native smoke timed out");process.exitCode=1;},15000);
let snapshot=false,replied=false;
child.stderr.on("data",b=>process.stderr.write(b));
child.on("error",e=>{clearTimeout(timer);console.error(e);process.exitCode=1;});
createInterface({input:child.stdout}).on("line",line=>{
  try {
    const value=JSON.parse(line);
    if(Array.isArray(value.sessions)&&!snapshot){
      snapshot=true;expect(value.current===null||typeof value.current==="object").toBeTruthy();
      console.log(`Native snapshot OK: media ${value.sessions.length} session(s), audio ${value.audio?.sessions?.length??"unavailable"} session(s), master volume ${value.audio?.master?.volume??"unavailable"}`);
      child.stdin.write(JSON.stringify({id:1,command:"play-pause",session_id:"nonexistent-test-session",expires_at:Date.now()+5000})+"\n");
    }
    if(value.reply===1){
      expect(value.ok).toBe(false);
      if(mac){
        // Exercise the slider command envelope without touching the system volume.
        child.stdin.write(JSON.stringify({id:2,command:"volume",target:"master",value:0.5,expires_at:0})+"\n");
      } else {replied=true;child.stdin.end();}
    }
    if(mac&&value.reply===2){
      expect(value.ok).toBe(false);expect(value.error).toMatch(/expired/i);
      replied=true;child.stdin.end();
    }
  }catch(e){console.error(e);process.exitCode=1;child.kill();}
});
child.on("close",code=>{clearTimeout(timer);if(code!==0||!snapshot||!replied) process.exitCode=1;else console.log("Native command rejection and clean shutdown OK");});
