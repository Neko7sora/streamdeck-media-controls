import {parseArgs} from "node:util";
import {startSimulator} from "./server.mjs";
import {runDemo} from "./demo.mjs";

const {values} = parseArgs({options:{
  trace:{type:"boolean"}, demo:{type:"boolean"}, watch:{type:"boolean"}, language:{type:"string"}
}});
if (values.demo && values.watch) throw new Error("Use --watch with the interactive simulator.");
const arrows = {toPlugin:"→", fromPlugin:"←", toInspector:"→ UI", fromInspector:"← UI"};
function log(frame) {
  if (values.trace) return console.log(JSON.stringify(frame));
  if (!values.demo) return;
  const {direction, target, message:{event, payload}} = frame;
  const changes = event === "setFeedback" ? [payload.status, payload.value, payload.position, payload.volume]
    .filter(value => value && !value.startsWith("data:")) : [];
  console.log([arrows[direction], event, target, ...changes].filter(Boolean).join(" "));
}
const simulator = await startSimulator({onFrame:log, watch:values.watch, language:values.language});
// A terminal and npm can both forward the interrupt while the child is still exiting.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, simulator.close);
if (values.demo) {
  try { await runDemo(simulator.url); }
  finally { await simulator.close(); }
} else {
  console.error(`Stream Deck シミュレーターをブラウザで開いてください。\n${simulator.url}\nテスト用メディアを使用します。終了は Ctrl+C です。`);
  if (values.watch) console.error("プラグイン本体、翻訳、パネル、設定画面を監視中です。保存すると自動で反映されます。");
}
const error = await simulator.done;
if (error) throw error;
