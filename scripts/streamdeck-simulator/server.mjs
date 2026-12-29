import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {cp, readFile, mkdir, mkdtemp, rm} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {createServer} from "node:http";
import {join, resolve} from "node:path";
import {build} from "rolldown";
import {WebSocketServer} from "ws";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};
import {buildUI} from "./build-ui.mjs";
import {Deck} from "./deck.mjs";

const root = resolve(import.meta.dirname, "../..");
const pluginName = manifest.UUID + ".sdPlugin";
const source = join(root, "app/src/plugin");

async function buildSimulator(directory) {
  await mkdir(directory);
  await cp(join(source, "manifest.json"), join(directory, "manifest.json"));
  await cp(join(source, "imgs/actions"), join(directory, "imgs/actions"), {recursive:true});
  await build({
    cwd:root, input:"./app/src/plugin.ts", platform:"node",
    output:{file:join(directory, manifest.CodePath),format:"esm",codeSplitting:false},
    external:[/^(@elgato\/|sharp$|ws$)/],
    transform:{decorator:{legacy:true},target:"node" + manifest.Nodejs.Version,define:{__INCLUDE_ICUE__:"true"}},
    plugins:[{
      name:"simulated-media",
      resolveId(id) {
        if(/\/(native-client|windows-media)\.js$/.test(id)) return join(import.meta.dirname, "media.mjs");
      }
    }]
  });
}

function assets() {
  const files = new Map();
  for (const file of ["index.html", "panel.css", "plus.webp", "xl.webp",
    "ui/settings.html", "ui/settings.js",
    "ui/localization.js", "ui/settings.css", "imgs/actions/play-pause.png"]) {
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

export async function startSimulator({onFrame} = {}) {
  const files = assets();
  const deck = new Deck(onFrame);
  const token = randomUUID();
  let host;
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
  const registered = Promise.withResolvers();
  const done = Promise.withResolvers();
  let child, exited, closing;
  const parent = join(root, "tests/.generated");
  await mkdir(parent, {recursive:true});
  const temporary = await mkdtemp(join(parent, "streamdeck-"));
  const directory = join(temporary, pluginName);

  function close(error) {
    return closing ??= (async () => {
      if (error) registered.reject(error);
      for (const socket of ws.clients) socket.terminate();
      ws.close();
      server.close();
      server.closeAllConnections();
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        child.kill();
        const force = setTimeout(() => child.kill("SIGKILL"), 2000).unref();
        await exited;
        clearTimeout(force);
      }
      await rm(temporary, {recursive:true, force:true, maxRetries:3});
      done.resolve(error);
    })();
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
        if (!deck.attachPanel(socket)) return socket.close(1008, "Panel already open");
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
        const accepted = inspector ? deck.registerInspector(socket, message) : deck.registerPlugin(socket, message);
        if (!accepted) return socket.close(1008, "Invalid registration");
        if (!inspector) {
          registered.resolve();
          socket.once("close", () => close(new Error("Plugin WebSocket disconnected")));
        }
        socket.on("message", (data, binary) => {
          const frame = read(socket, data, binary, inspector ? maxControlFrame : maxPluginFrame);
          if (!frame) return;
          if (inspector) deck.fromInspector(socket, frame);
          else deck.fromPlugin(frame);
        });
      });
    });
  });

  let timeout;
  try {
    const ui = join(temporary, "panel-ui.js");
    await Promise.all([buildSimulator(directory), buildUI(join(import.meta.dirname, "panel.jsx"), ui)]);
    files.get("/").html = await readFile(files.get("/").path, "utf8");
    files.set("/panel.js", {type:"text/javascript", path:ui});
    files.set("/panel-ui.css", {type:"text/css", path:join(temporary, "panel-ui.css")});
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = String(server.address().port);
    host = "127.0.0.1:" + port;
    timeout = setTimeout(() => registered.reject(new Error("Timed out waiting for registerPlugin")), 10000);
    // Keep child-process execution disabled even if the simulated media imports change.
    // The SDK needs loopback access and sharp loads a native addon.
    child = spawn(process.execPath, [
      "--permission", "--allow-addons", "--allow-net", "--allow-fs-read=*", "--allow-fs-write=" + directory,
      manifest.CodePath, "-port", port, "-pluginUUID", deck.pluginUUID,
      "-registerEvent", "registerPlugin", "-info", JSON.stringify(deck.info)
    ], {cwd:directory, windowsHide:true, stdio:["ignore", "inherit", "inherit"]});
    exited = new Promise(resolve => child.once("close", resolve));
    child.once("error", error => close(error));
    exited.then(code => close(new Error(`Plugin exited (${code ?? child.signalCode})`)));
    await registered.promise;
    return {url:`http://${host}/#${token}`, close:() => close(), done:done.promise};
  } catch (error) {
    await close();
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
