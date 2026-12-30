import {beforeAll, expect} from "vitest";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {withChromium} from "../support/chromium.mjs";
import {chromium} from "playwright";
import {fileURLToPath} from "node:url";

const site = new URL("../../dist/astro-site/", import.meta.url);
const hosted = "https://static.example/media-controls/";
const launch = {args:["--enable-gpu"]};
const modes = ["file", "standalone", "hosted"];

async function checkCompatibility(page) {
  const extension = page.getByRole("complementary", {name:"Chrome 拡張機能"});
  expect(await extension.textContent()).toMatch(/任意/);
  expect(await extension.getByRole("link", {name:"Chrome ウェブストア"}).getAttribute("href")).toBe("https://chromewebstore.google.com/detail/stream-deck-media-metadat/iagfcpchjohmpnnlcgppdcadehinhdpa");
  expect(await extension.getByRole("link", {name:"設定手順"}).getAttribute("href")).toMatch(/faq.ja.md#chrome-連携$/);
  const systems = page.locator(".systems");
  expect(await systems.locator("*:not(span, br)").count()).toBe(0);
  expect(await systems.textContent()).toMatch(/Windows 11 以降（x64）\s*macOS 13 以降（Intel／Apple Silicon）/);
}

async function checkStaticPage({browser}) {
  await using staticPage = await browser.newPage({javaScriptEnabled:false, offline:true});
  await staticPage.goto(new URL("index.html", site).href);
  expect(await staticPage.locator("h1").textContent()).toMatch(/Media\s*Controls/);
  expect(await staticPage.getByRole("link", {name:"Elgato Marketplaceからインストール"}).getAttribute("href")).toMatch(/^https:\/\/marketplace\.elgato\.com\//);
  expect(await staticPage.locator("iframe").isVisible()).toBe(false);
  await checkCompatibility(staticPage);
}

async function checkDemo(mode, {browser}) {
  const direct = mode !== "hosted";
  const start = mode === "standalone" ? new URL("../media-controls.html", site).href :
    direct ? new URL("index.html", site).href : hosted;
  await using page = await browser.newPage({hasTouch: mode === "hosted", locale:"ja-JP", viewport:{width:1280, height:850}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", e => { console.error(e); errors.push(e.message); });
  page.on("console", m => {
    if (m.type() === "error" || m.type() === "warning") {
      console.error(m.text());
      errors.push(m.text());
    }
  });
  page.on("websocket", () => errors.push("Unexpected WebSocket"));
  await page.route("**/*", route => {
    const url = route.request().url();
    if ((url === start && direct) || (mode === "file" && url.startsWith(site.href))) return route.continue();
    if (!direct && url.startsWith(hosted)) {
      const file = new URL(url.slice(hosted.length) || "index.html", site);
      expect(file.href.startsWith(site.href)).toBeTruthy();
      return route.fulfill({path:fileURLToPath(file)});
    }
    errors.push(url);
    return route.abort();
  });
  if (direct) await page.context().setOffline(true);
  await page.goto(start);
  const panel = page.frameLocator("figure iframe");
  const button = name => panel.getByRole("button", {name, exact:true});
  const screen = button("now-playing-dial タッチ");
  const system = button("volume-dial タッチ");
  await system.getByText("42%").waitFor();
  await checkCompatibility(page);
  await button("volume-dial XL #2 タッチ").getByText("80%").waitFor();
  await panel.locator("#keys img").nth(35).waitFor();
  expect(await panel.locator("#keys img").count()).toBe(36);
  expect(await panel.locator(".knob").count()).toBe(6);
  expect(await panel.locator(".screen").count()).toBe(6);
  await panel.locator("#front").evaluate(image => image.decode());
  await panel.locator(".deck img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
  const speed = button("speed-dial タッチ");
  await speed.getByText("1×", {exact:true}).waitFor();
  await button("speed-dial 右に回す").click();
  await speed.getByText("1.25×", {exact:true}).waitFor();
  await button("speed-dial 左に回す").click();
  await speed.getByText("1×", {exact:true}).waitFor();
  await screen.getByText("±5s").waitFor();
  const dialog = page.getByRole("dialog");
  for (const name of ["使い方", "使い方を見る", "よくある質問"]) {
    const trigger = page.getByRole("button", {name, exact:true});
    await trigger.click();
    await dialog.waitFor();
    if (name === "よくある質問") {
      await dialog.getByText(/Intel 搭載モデルと Apple Silicon 搭載モデル/).waitFor();
      await dialog.getByText("Chrome 拡張は必要ですか？").click();
      await dialog.getByText(/任意です/).waitFor();
    } else {
      await dialog.getByText(/Elgato Marketplace/).waitFor();
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
  }
  await button("play-pause").click();
  await screen.getByText("Playing").waitFor();
  await button("now-playing-dial 押す").click();
  await screen.getByText("Paused").waitFor();
  const cover = screen.locator('img[data-field="artwork"]');
  await cover.waitFor();
  const firstCover = await cover.getAttribute("src");
  expect(firstCover).toMatch(/^data:image\/jpeg;base64,/);
  await button("next").click();
  await screen.locator(`img[data-field="artwork"]:not([src="${firstCover}"])`).waitFor();
  await cover.evaluate(image => image.decode());
  expect(await panel.locator(".device .toolbar [role=radiogroup]").count()).toBe(0);
  await button("rate-up").locator("img").waitFor();
  await button("rate-down").locator("img").waitFor();
  await button("volume-down").click();
  await system.getByText("40%").waitFor();
  await button("volume-dial 右に回す").click();
  await system.getByText("42%").waitFor();
  await button("volume-dial XL #2 押す").press("ArrowRight");
  await button("volume-dial XL #2 タッチ").getByText("82%").waitFor();
  await system.getByText("42%").waitFor();
  const {width, height} = await screen.boundingBox();
  await screen.click({position:{x:width * .75, y:height * .9}});
  await screen.getByText(/^3:0[0-2] \/ 4:00$/).waitFor();
  await button("拡大表示").click();
  await panel.locator("#stage.zoomed").waitFor();
  await button("拡大表示").click();
  await button("3D 表示").click();
  await panel.locator("#model").waitFor();
  await button("3D 表示").click();
  await page.locator("#expand").click();
  expect(await page.locator("#expand").getAttribute("aria-expanded")).toBe("true");
  await panel.locator("#frames").getByText("dialRotate").first().waitFor();
  await panel.getByRole("radio", {name:"アクション設定", exact:true}).click();
  await panel.getByRole("button", {name:/設定するアクション/}).click();
  await panel.getByRole("listbox").waitFor();
  await page.keyboard.press("End");
  await panel.getByRole("option", {name:"now-playing-dial", exact:true}).click();
  const inspector = panel.frameLocator("#inspector iframe");
  await inspector.locator("#media option[value='demo-1']").waitFor({state:"attached"});
  await inspector.locator("#dial-mode").selectOption("rate");
  await screen.getByText("1×", {exact:true}).waitFor();
  await button("rate-down").click();
  await screen.getByText("0.75×", {exact:true}).waitFor();
  await button("rate-up").click();
  await screen.getByText("1×", {exact:true}).waitFor();
  await button("now-playing-dial 右に回す").click();
  await screen.getByText("1.25×", {exact:true}).waitFor();
  await button("playback-time").click();
  await screen.getByText("1×", {exact:true}).waitFor();
  await inspector.locator("#dial-mode").selectOption("seek");
  await inspector.locator("#seek-step").selectOption("10");
  await screen.getByText("±10s").waitFor();
  await inspector.locator("#appearance-settings summary").click();
  await inspector.locator("#show-artwork").uncheck();
  await screen.locator('[data-field="artwork"]').waitFor({state:"hidden"});
  await button("切断").click();
  await button("再接続").click();
  await screen.getByText("±10s").waitFor();
  await page.locator("#expand").click();
  await button("stop").click();
  await screen.getByText("Stopped").waitFor();
  await button("seek-forward").click();
  await screen.getByText("0:05 / 4:00").waitFor();
  for (const width of [320, 390, 790, 800, 1440]) {
    await page.setViewportSize({width, height:800});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    expect(await page.locator("nav").evaluate(nav =>
      [...nav.querySelectorAll("*")].every(el => !el.clientWidth || el.scrollWidth <= el.clientWidth + 1)
    ), "Navigation should fit at " + width).toBeTruthy();
    expect(await panel.locator("html").evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  }
  expect(errors).toStrictEqual([]);
}

if (import.meta.main) {
  await using browser = await chromium.launch(launch);
  await checkStaticPage({browser});
  for (const mode of modes) await checkDemo(mode, {browser});
} else {
  // Build only when this file is selected, including watch reruns. Keep Astro
  // and its production Vite build in a separate process from the test runner.
  beforeAll(async () => {
    await promisify(execFile)(process.execPath, ["scripts/website/build.mjs"], {
      env:{...process.env, NODE_ENV:"production"}, windowsHide:true
    });
  }, 120_000);
  const test = withChromium(launch);
  test("Astro landing page without JavaScript", checkStaticPage);
  test.for(modes)("offline simulator and settings in %s distribution", checkDemo);
}
