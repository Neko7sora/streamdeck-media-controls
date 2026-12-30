import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {cp, readFile, mkdir, mkdtemp, rm} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {createServer} from "node:http";
import {dirname, join, resolve} from "node:path";
import {build, watch as watchBundle} from "rolldown";
import {WebSocketServer} from "ws";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};
import {previewLocales} from "../build-locales.mjs";
import {buildUI, watchUIBundle} from "./build-ui.mjs";
import {startPluginSession} from "./plugin-session.mjs";

const root = resolve(import.meta.dirname, "../..");
const pluginName = manifest.UUID + ".sdPlugin";
const source = join(root, "app/src/plugin");
const panelEntry = join(import.meta.dirname, "panel.jsx");

function pluginOptions(directory) {
  return {
    cwd:root, input:"./app/src/plugin.ts", platform:"node",
    output:{dir:directory,entryFileNames:manifest.CodePath,format:"esm",codeSplitting:false},
    external:[/^(@elgato\/|sharp$|ws$)/],
    transform:{decorator:{legacy:true},target:"node" + manifest.Nodejs.Version,define:{__INCLUDE_ICUE__:"true"}},
    plugins:[previewLocales(), {
      name:"simulated-media",
      async buildStart() {
        await mkdir(directory, {recursive:true});
        await cp(join(source, "manifest.json"), join(directory, "manifest.json"));
        await cp(join(source, "imgs/actions"), join(directory, "imgs/actions"), {recursive:true});
      },
      resolveId(id) {
        if(/\/(native-client|windows-media)\.js$/.test(id)) return join(import.meta.dirname, "media.mjs");
      }
    }]
  };
}

export async function buildSimulatorBundle(directory) {
  await Promise.all([
    build(pluginOptions(join(directory, pluginName))),
    buildUI(panelEntry, join(directory, "panel-ui.js")),
  ]);
}

function assets() {
  const files = new Map();
  for (const file of ["index.html", "panel.css", "plus.webp", "xl.webp",
    "ui/settings.html", "ui/settings.js",
    "ui/settings.css", "imgs/actions/play-pause.png"]) {
    const type = {html:"text/html", js:"text/javascript", css:"text/css", png:"image/png", webp:"image/webp"}[file.split(".").at(-1)];
    const path = file.includes("/") ? join(source, file) : join(import.meta.dirname, file);
    files.set(file === "index.html" ? "/" : "/" + file, {type, path});
  }
  files.set("/plus.mesh", {type:"application/octet-stream", path:join(import.meta.dirname, "plus.mesh.gz"), gzip:true});
  files.set("/xl.mesh", {type:"application/octet-stream", path:join(import.meta.dirname, "xl.mesh.gz"), gzip:true});
  return files;
}

const maxPluginFrame = 2 * 1024 * 1024;
const maxControlFrame = 64 * 1024;

function read(socket, bytes, binary, limit = maxControlFrame) {
  if (socket.readyState !== 1) return;
  if (bytes.length > limit) {
    socket.close(1009, "Message too large");
    return;
  }
  if (!binary) {
    try {
      const message = JSON.parse(bytes);
      if (typeof message?.event === "string") return message;
    } catch { /* Reject non-JSON frames. */ }
  }
  socket.close(1008, "Expected a JSON event");
}

export async function startSimulator({onFrame, bundle, watch = false, language = "ja", onWatchError = console.error} = {}) {
  if (watch && bundle) throw new Error("Watch mode requires a source build.");
  const locale = new Intl.Locale(language).toString();
  const files = assets();
  const settings = new Map();
  const token = randomUUID();
  let host, port;
  const server = createServer((req, res) => {
    const file = files.get(req.url);
    if (req.headers.host !== host || req.method !== "GET" || !file) return res.writeHead(404).end();
    if (file.gzip) res.setHeader("Content-Encoding", "gzip");
    // React Aria injects focus and overlay styles. Authorize only this document's styles.
    const nonce = req.url === "/" ? randomUUID() : null;
    const styles = nonce ? `style-src 'self' 'nonce-${nonce}'; ` : "";
    res.writeHead(200, {
      "Content-Type":file.type, "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer", "Cross-Origin-Resource-Policy":"same-origin",
      "Content-Security-Policy":`default-src 'self'; ${styles}img-src 'self' data:; connect-src 'self' ws://${host}; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`
    });
    if (nonce) return res.end(file.html.replace("<head>", `<head><meta name="csp-nonce" nonce="${nonce}">`));
    const stream = createReadStream(file.path);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });
  const ws = new WebSocketServer({noServer:true, maxPayload:maxPluginFrame});
  const done = Promise.withResolvers();
  let active, pending, closing, uiWatcher, pluginWatcher;
  const parent = join(root, "tests/.generated");
  await mkdir(parent, {recursive:true});
  const temporary = await mkdtemp(join(parent, "streamdeck-"));
  const directory = join(temporary, pluginName);

  function close(error) {
    return closing ??= (async () => {
      for (const socket of ws.clients) socket.terminate();
      ws.close();
      server.close();
      server.closeAllConnections();
      await Promise.all([uiWatcher?.close(), pluginWatcher?.close(), active?.stop(), pending?.stop()]);
      await rm(temporary, {recursive:true, force:true, maxRetries:3});
      done.resolve(error);
    })();
  }

  async function activate(path) {
    if (closing) return;
    const session = startPluginSession({
      directory:path, port, settings, onFrame, language:locale,
      onFailure(error) { if (session === active) void close(error); }
    });
    pending = session;
    try {
      await session.ready;
    } catch (error) {
      await session.stop();
      throw error;
    } finally {
      pending = undefined;
    }
    const previous = active;
    active = session;
    files.set("/ui/localization.js", {type:"text/javascript", path:join(path, "ui/localization.js")});
    if (previous) {
      previous.deck.reloadPanel();
      await previous.stop();
      await rm(previous.directory, {recursive:true, force:true, maxRetries:3});
    }
  }

  // A broken edit must leave the last registered SDK and its panel running.
  function watchPlugin() {
    const first = Promise.withResolvers();
    const output = join(temporary, "build", pluginName);
    const options = pluginOptions(output);
    options.plugins.push({
      name:"activate-simulator-plugin",
      // Finish copying this build before the watcher can overwrite the output.
      async writeBundle() {
        if (closing) return;
        const next = join(temporary, randomUUID() + ".sdPlugin");
        try {
          await cp(output, next, {recursive:true});
          await activate(next);
        } finally {
          if (active?.directory !== next) await rm(next, {recursive:true, force:true, maxRetries:3});
        }
      }
    });
    pluginWatcher = watchBundle({...options, watch:{buildDelay:100}});
    pluginWatcher.on("event", async event => {
      await event.result?.close();
      if (event.code === "BUNDLE_END") first.resolve();
      if (event.code === "ERROR" && !closing) {
        if (active) onWatchError(event.error);
        else first.reject(event.error);
      }
    });
    return first.promise;
  }

  server.on("upgrade", (req, connection, head) => {
    const origin = req.headers.origin;
    const panel = req.url === "/panel";
    const validOrigin = origin === `http://${host}`;
    // The Node SDK omits Origin. Both browser connections must come from this instance.
    const allowed = panel
      ? validOrigin && req.headers["sec-websocket-protocol"] === token
      : req.url === "/" && (origin === undefined || validOrigin);
    if (req.headers.host !== host || ws.clients.size >= 8 || !allowed) {
      return connection.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
    ws.handleUpgrade(req, connection, head, socket => {
      socket.on("error", () => socket.terminate());
      if (panel) {
        const deck = active?.deck;
        if (!deck?.attachPanel(socket)) return socket.close(1008, "Panel unavailable");
        socket.on("message", (data, binary) => {
          const message = read(socket, data, binary);
          if (message) deck.input(message);
        });
        return;
      }
      const timer = setTimeout(() => socket.terminate(), 5000).unref();
      socket.once("close", () => clearTimeout(timer));
      socket.once("message", (data, binary) => {
        clearTimeout(timer);
        const message = read(socket, data, binary);
        if (!message) return;
        const inspector = validOrigin;
        const session = inspector ? active : pending;
        const accepted = inspector ? session?.deck.registerInspector(socket, message) : session?.register(socket, message);
        if (!accepted) return socket.close(1008, "Invalid registration");
        socket.on("message", (data, binary) => {
          if (session !== active && session !== pending) return;
          const frame = read(socket, data, binary, inspector ? maxControlFrame : maxPluginFrame);
          if (!frame) return;
          if (inspector) session.deck.fromInspector(socket, frame);
          else session.deck.fromPlugin(frame);
        });
      });
    });
  });

  try {
    // Even with a prebuilt test bundle, each SDK child has its own writable directory.
    const ui = join(temporary, "panel-ui.js");
    const index = files.get("/");
    if (watch) {
      const inputs = Array.from(files.values(), file => file.path);
      const styles = new Map([
        [files.get("/panel.css").path, "panel"],
        [files.get("/ui/settings.css").path, "inspector"]
      ]);
      uiWatcher = await watchUIBundle(panelEntry, ui, inputs, async changed => {
        if (changed.length && changed.every(file => styles.has(resolve(file)))) {
          for (const file of changed) active?.deck.reloadStylesheet(styles.get(resolve(file)));
          return;
        }
        if (changed.length && changed.every(file => dirname(resolve(file)) === join(source, "ui"))) {
          return active?.deck.reloadInspector();
        }
        index.html = await readFile(index.path, "utf8");
        active?.deck.reloadPanel();
      });
      await uiWatcher.ready;
    } else if (bundle) await cp(bundle, temporary, {recursive:true});
    else await buildSimulatorBundle(temporary);
    index.html = await readFile(index.path, "utf8");
    files.set("/panel.js", {type:"text/javascript", path:ui});
    files.set("/panel-ui.css", {type:"text/css", path:join(temporary, "panel-ui.css")});
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    port = String(server.address().port);
    host = "127.0.0.1:" + port;
    if (watch) await watchPlugin();
    else await activate(directory);
    const stop = () => close();
    return {url:`http://${host}/#${token}`, close:stop, done:done.promise, [Symbol.asyncDispose]:stop};
  } catch (error) {
    await close();
    throw error;
  }
}
