import {EventEmitter, once} from "node:events";
import {appendFile, cp, mkdir, mkdtempDisposable, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright";
import {expect} from "vitest";

// Edit a disposable checkout so the developer's source and running preview are untouched.
const root = resolve(import.meta.dirname, "../..");
const parent = join(root, "tests/.generated");
await mkdir(parent, {recursive:true});
await using copy = await mkdtempDisposable(join(parent, "watch-ui-"));
const panel = "scripts/streamdeck-simulator";
for (const file of ["app/src", panel, "scripts/now-playing-layout.mjs"]) {
  await cp(join(root, file), join(copy.path, file), {recursive:true});
}
const {startSimulator} = await import(pathToFileURL(join(copy.path, panel, "server.mjs")));
const events = new EventEmitter();
const simulator = await startSimulator({watch:true, onWatchError:error => events.emit("buildError", error)});
let browser;
try {
  browser = await chromium.launch({headless:true});
  const page = await browser.newPage({locale:"ja-JP"});
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(simulator.url);
  const ready = async () => {
    await page.locator("#keys img").nth(35).waitFor();
    expect(page.url()).toBe(simulator.url);
  };
  await ready();

  // Saving the inspector must keep the selected action and its live SDK connection.
  await page.getByRole("button", {name:"now-playing-dial 押す", exact:true}).click({button:"right"});
  const inspector = page.frameLocator("#inspector iframe");
  const step = inspector.locator("#seek-step");
  const dial = page.getByRole("button", {name:"now-playing-dial タッチ", exact:true});
  await step.selectOption("10");
  await dial.getByText("±10s").waitFor();
  await appendFile(join(copy.path, "app/src/plugin/ui/settings.js"), '\ndocument.body.dataset.updated="yes";\n');
  await inspector.locator('body[data-updated="yes"]').waitFor();
  await inspector.locator('#seek-step option[value="10"]:checked').waitFor({state:"attached"});
  // Failed edits must leave the existing panel and its SDK child interactive.
  const action = join(copy.path, "app/src/streamdeck/now-playing-actions.ts");
  const original = await readFile(action, "utf8");
  const failed = once(events, "buildError", {signal:AbortSignal.timeout(15_000)});
  await appendFile(action, "\nconst incomplete = ;\n");
  await failed;
  await step.selectOption("30");
  await dial.getByText("±30s").waitFor();
  await writeFile(action, original.replace("seconds:seekStep(s)", "seconds:seekStep(s)+1"));
  await dial.getByText("±31s").waitFor();
  await ready();

  // A bundle can compile successfully and still exit before registering with the host.
  const entry = join(copy.path, "app/src/plugin.ts");
  const boot = await readFile(entry, "utf8");
  const exited = once(events, "buildError", {signal:AbortSignal.timeout(15_000)});
  await writeFile(entry, "process.exit(7);\n" + boot);
  const [error] = await exited;
  expect(error.message).toContain("Plugin exited (7)");
  await page.getByRole("button", {name:"now-playing-dial 押す", exact:true}).click({button:"right"});
  await step.selectOption("10");
  await dial.getByText("±11s").waitFor();
  const reloaded = page.waitForEvent("domcontentloaded");
  await writeFile(entry, boot);
  await reloaded;
  await ready();
  await dial.getByText("±11s").waitFor();

  // The panel and static files use Vite's existing output, including the nonce-protected HTML.
  const directory = join(copy.path, panel);
  await appendFile(join(directory, "panel.jsx"), '\ndocument.body.dataset.updated="yes";\n');
  await page.locator('body[data-updated="yes"]').waitFor();
  await ready();
  await appendFile(join(directory, "panel.css"), "\n:root { --watch-test: updated; }\n");
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--watch-test").trim() === "updated");
  await ready();
  const html = join(directory, "index.html");
  await writeFile(html, (await readFile(html, "utf8")).replace("</title>", " updated</title>"));
  await page.waitForFunction(() => document.title.endsWith(" updated"));
  await ready();
  expect(errors).toStrictEqual([]);
  console.log("Simulator watch: settings preserved, TypeScript error recovery, JSX, CSS and HTML reloaded on the same URL.");
} finally {
  await browser?.close();
  await simulator.close();
}
