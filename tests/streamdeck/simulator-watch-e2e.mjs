import {execFile} from "node:child_process";
import {EventEmitter, once} from "node:events";
import {appendFile, cp, mkdir, mkdtempDisposable, readFile, unlink, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {promisify} from "node:util";
import {chromium} from "playwright";
import {expect, test} from "vitest";

// Edit a disposable checkout so the developer's source and running preview are untouched.
async function checkReloads() {
  const root = resolve(import.meta.dirname, "../..");
  const parent = join(root, "tests/.generated");
  await mkdir(parent, {recursive:true});
  await using copy = await mkdtempDisposable(join(parent, "watch-ui-"));
  const panel = "scripts/streamdeck-simulator";
  for (const file of ["app/src", "app/locales/en.json", "app/locales/ja.json", panel,
    "scripts/build-locales.mjs", "scripts/now-playing-layout.mjs"]) {
    await cp(join(root, file), join(copy.path, file), {recursive:true});
  }
  const {startSimulator} = await import(pathToFileURL(join(copy.path, panel, "server.mjs")));
  const events = new EventEmitter();
  await using simulator = await startSimulator({watch:true, language:"fr-CA", onWatchError:error => events.emit("buildError", error)});
  await using browser = await chromium.launch({headless:true});
  const page = await browser.newPage({locale:"ja-JP"});
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(simulator.url);
  const ready = async () => {
    await page.locator("#keys img").nth(35).waitFor();
    expect(page.url()).toBe(simulator.url);
  };
  await ready();

  // Saving the inspector must keep the selected action and its live SDK connection.
  const inspect = () => page.getByRole("button", {name:"now-playing-dial 押す", exact:true}).click({button:"right"});
  await inspect();
  const inspector = page.frameLocator("#inspector iframe");
  const step = inspector.locator("#seek-step");
  const dial = page.getByRole("button", {name:"now-playing-dial タッチ", exact:true});
  await step.selectOption("10");
  await dial.getByText("±10s").waitFor();
  expect(await inspector.locator("html").getAttribute("lang")).toBe("en");

  // Stylesheet updates must not navigate either document or reconnect the SDK.
  const directory = join(copy.path, panel);
  const connections = [];
  const connected = socket => connections.push(new URL(socket.url()).pathname);
  page.on("websocket", connected);
  await inspector.locator("#appearance-settings summary").click();
  await step.focus();
  for (const value of ["first", "second"]) {
    await Promise.all([
      appendFile(join(directory, "panel.css"), `\n:root { --panel-test: ${value}; }\n`),
      appendFile(join(copy.path, "app/src/plugin/ui/settings.css"), `\n:root { --inspector-test: ${value}; }\n`)
    ]);
    await page.waitForFunction(value => {
      const frame = document.querySelector("#inspector iframe")?.contentDocument;
      return frame && getComputedStyle(document.documentElement).getPropertyValue("--panel-test").trim() === value &&
        getComputedStyle(frame.documentElement).getPropertyValue("--inspector-test").trim() === value &&
        !document.querySelector("link[data-reloading]") && !frame.querySelector("link[data-reloading]");
    }, value);
    expect(await page.locator('link[href="/panel.css"]').count()).toBe(1);
    expect(await inspector.locator('link[href="settings.css"]').count()).toBe(1);
    expect(await inspector.locator("#appearance-settings").evaluate(details => details.open)).toBe(true);
    expect(await step.evaluate(node => node === document.activeElement)).toBe(true);
  }
  page.off("websocket", connected);
  expect(connections).toEqual([]);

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
  await inspect();
  await step.selectOption("10");
  await dial.getByText("±11s").waitFor();
  const reloaded = page.waitForEvent("domcontentloaded");
  await writeFile(entry, boot);
  await reloaded;
  await ready();
  await dial.getByText("±11s").waitFor();
  await writeFile(action, original);
  await dial.getByText("±10s").waitFor();

  // The panel and static files use Vite's existing output, including the nonce-protected HTML.
  await appendFile(join(directory, "panel.jsx"), '\ndocument.body.dataset.updated="yes";\n');
  await page.locator('body[data-updated="yes"]').waitFor();
  await ready();
  const html = join(directory, "index.html");
  await writeFile(html, (await readFile(html, "utf8")).replace("</title>", " updated</title>"));
  await page.waitForFunction(() => document.title.endsWith(" updated"));
  await ready();

  // A new parent language must reach both runtimes together without running locales:build.
  const catalog = join(copy.path, "app/locales/fr.json");
  const translated = {
    "dial.seekStep":"±{seconds} s", "time.seconds":"{seconds} secondes",
    "playback.playing":"Lecture", "playback.paused":"En pause"
  };
  await writeFile(catalog, JSON.stringify(translated));
  await dial.getByText("±10 s").waitFor();
  await inspect();
  await step.locator('option[value="10"]:checked').waitFor({state:"attached"});
  expect(await inspector.locator("html").getAttribute("lang")).toBe("fr");
  expect(await step.locator("option:checked").textContent()).toBe("10 secondes");

  // A separate, non-watching CLI session must pick up the same ungenerated catalog.
  const {stdout} = await promisify(execFile)(process.execPath, [
    join(directory, "index.mjs"), "--demo", "--language", "fr-CA"
  ], {cwd:copy.path, timeout:45_000, windowsHide:true});
  expect(stdout).toContain("Lecture");
  expect(stdout).toContain("En pause");
  expect(stdout).toContain("±10 s");
  expect(stdout).toContain("2:10 / 4:00");

  const syntax = once(events, "buildError", {signal:AbortSignal.timeout(15_000)});
  await writeFile(catalog, '{"time.seconds":');
  const [parseError] = await syntax;
  expect(parseError.message).toContain("app/locales/fr.json:");
  const invalid = once(events, "buildError", {signal:AbortSignal.timeout(15_000)});
  await writeFile(catalog, JSON.stringify({...translated, "time.seconds":"secondes"}));
  const [validation] = await invalid;
  expect(validation.message).toContain("Placeholder mismatch: fr: time.seconds");
  await step.selectOption("30");
  await dial.getByText("±30 s").waitFor();
  await writeFile(catalog, JSON.stringify({"dial.seekStep":"{seconds} sec"}));
  await dial.getByText("30 sec").waitFor();
  await inspect();
  await step.locator('option[value="30"]:checked').waitFor({state:"attached"});
  expect(await step.locator("option:checked").textContent()).toBe("30 s");
  await unlink(catalog);
  await dial.getByText("±30s").waitFor();
  await ready();
  for (const file of ["app/src/locale-data.generated.ts", "app/src/plugin/ui/localization.js"]) {
    expect(await readFile(join(copy.path, file), "utf8")).toBe(await readFile(join(root, file), "utf8"));
  }
  expect(errors).toStrictEqual([]);
  console.log("Simulator watch: settings preserved, TypeScript and translation errors recovered, JSX, CSS and HTML reloaded.");
}

if (import.meta.main) await checkReloads();
else test("simulator watch: retain settings and recover from failed rebuilds", checkReloads);
