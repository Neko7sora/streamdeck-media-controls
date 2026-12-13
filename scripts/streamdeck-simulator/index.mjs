import {parseArgs} from "node:util";
import {startSimulator} from "./server.mjs";
import {runDemo} from "./demo.mjs";

const {values} = parseArgs({options:{trace:{type:"boolean"}, demo:{type:"boolean"}}});
const arrows = {toPlugin:"→", fromPlugin:"←", toInspector:"→ UI", fromInspector:"← UI"};
function log(frame) {
  if (values.trace) return console.log(JSON.stringify(frame));
  if (!values.demo) return;
  const {direction, target, message:{event, payload}} = frame;
  const changes = event === "setFeedback" ? [payload.status, payload.value, payload.position, payload.volume]
    .filter(value => value && !value.startsWith("data:")) : [];
  console.log([arrows[direction], event, target, ...changes].filter(Boolean).join(" "));
}
const simulator = await startSimulator({onFrame:log});
// A terminal and npm can both forward the interrupt while the child is still exiting.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, simulator.close);
if (values.demo) {
  try { await runDemo(simulator.url); }
  finally { await simulator.close(); }
} else {
  console.error(`Stream Deck シミュレーターをブラウザで開いてください。\n${simulator.url}\nテスト用メディアを使用します。終了は Ctrl+C です。`);
}
const error = await simulator.done;
if (error) throw error;
