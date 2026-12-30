import {spawn} from "node:child_process";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};
import {Deck} from "./deck.mjs";

// Only saved settings cross a rebuild. Each SDK process gets fresh registration
// credentials, action contexts and a private working directory.
export function startPluginSession({directory, port, settings, language, onFrame, onFailure}) {
  const deck = new Deck(onFrame, settings);
  deck.info.application.language = language;
  const registered = Promise.withResolvers();
  // Keep child-process execution disabled. The SDK needs loopback and sharp loads a native addon.
  const child = spawn(process.execPath, [
    "--permission", "--allow-addons", "--allow-net", "--allow-fs-read=*", "--allow-fs-write=" + directory,
    manifest.CodePath, "-port", port, "-pluginUUID", deck.pluginUUID,
    "-registerEvent", "registerPlugin", "-info", JSON.stringify(deck.info)
  ], {cwd:directory, windowsHide:true, stdio:["ignore", "inherit", "inherit"]});
  const timeout = setTimeout(() => registered.reject(new Error("Timed out waiting for registerPlugin")), 10000);
  const exited = new Promise(resolve => child.once("close", resolve));
  let stopping;
  function fail(error) {
    if (stopping) return;
    registered.reject(error);
    onFailure(error);
  }
  child.once("error", fail);
  exited.then(code => fail(new Error(`Plugin exited (${code ?? child.signalCode})`)));
  return {
    deck, directory,
    ready:registered.promise.finally(() => clearTimeout(timeout)),
    register(socket, message) {
      if (!deck.registerPlugin(socket, message)) return false;
      socket.once("close", () => fail(new Error("Plugin WebSocket disconnected")));
      registered.resolve();
      return true;
    },
    stop() {
      return stopping ??= (async () => {
        registered.reject(new Error("Simulator stopped"));
        if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
        child.kill();
        const force = setTimeout(() => child.kill("SIGKILL"), 2000).unref();
        await exited;
        clearTimeout(force);
      })();
    }
  };
}
