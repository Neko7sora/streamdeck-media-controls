import {artwork} from "site-assets";

// Only the subset of the SDK used by the visual actions. Each iframe owns a
// fresh Deck, media state and settings. No connection to Stream Deck or the OS.
export class SingletonAction {
  actions = new Set();
}
export function action({UUID}) {
  return Class => { Class.UUID = UUID; };
}

const ui = {
  onSendToPlugin(handler) { this.receive = handler; },
  async sendToPropertyInspector(payload) {
    this.action?.send("sendToPropertyInspector", payload);
  }
};
export default {ui, logger:console, system:{onDidReceiveDeepLink() {}}};

export function registerActions(deck, handlers) {
  const actions = new Map(handlers.map(handler => [handler.constructor.UUID, handler]));
  const instances = new Map();
  function dispatch({action, context, event, payload}) {
    const handler = actions.get(action);
    if (!handler) return;
    if (event === "willAppear") {
      const instance = {
        id:context,
        settings:payload.settings,
        isKey:() => payload.controller === "Keypad",
        isDial:() => payload.controller === "Encoder",
        send:(event, payload) => deck.fromPlugin({event, context, payload}),
        async setImage(image) { this.send("setImage", {image}); },
        async setTitle(title) { this.send("setTitle", {title}); },
        async setFeedback(changes) {
          const fallback = changes.artwork === "imgs/actions/play-pause.png";
          this.send("setFeedback", fallback ? {...changes, artwork} : changes);
        },
        async setFeedbackLayout(layout) { this.send("setFeedbackLayout", {layout}); },
        async showAlert() { this.send("showAlert"); },
        async getSettings() { return this.settings; },
        async setSettings(settings) {
          this.settings = settings;
          this.send("setSettings", settings);
        }
      };
      handler.actions.add(instance);
      instances.set(context, instance);
    }
    const instance = instances.get(context);
    if (!instance) return;
    const ev = {action:instance, payload};
    if (event === "didReceiveSettings") instance.settings = payload.settings;
    if (event === "propertyInspectorDidAppear") ui.action = instance;
    if (event === "propertyInspectorDidDisappear") ui.action = undefined;
    if (event === "sendToPlugin") ui.receive(ev);
    const method = "on" + event[0].toUpperCase() + event.slice(1);
    handler[method]?.(ev);
    if (event === "willDisappear") {
      handler.actions.delete(instance);
      instances.delete(context);
    }
  }
  const plugin = {readyState:1, send:data => dispatch(JSON.parse(data))};
  deck.registerPlugin(plugin, {event:"registerPlugin", uuid:deck.pluginUUID});
}

// Synthetic media has no browser or iCUE integration.
export const chromeConnectionStatus = () => ({state:"unavailable"});
export const chromeIntegrationStatus = () => ({ready:false});
export function subscribeChromeIntegration() {}
export function receiveChromeDeepLink() { return false; }
export function takeChromeDeepLink() {}
export async function chromeCommand() { throw new Error("Demo media only"); }
export {chromeCommand as configureChromeIntegration, chromeCommand as setChromeIntegrationEnabled};

// Demo context IDs also work at non-secure static preview origins.
export function randomUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (n, i) => ([4,6,8,10].includes(i) ? "-" : "") + n.toString(16).padStart(2,"0")).join("");
}
