import {useLayoutEffect, useReducer, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {Provider} from "@react-spectrum/s2/Provider";
import {ActionButton} from "@react-spectrum/s2/ActionButton";
import {ToggleButtonGroup, ToggleButton} from "@react-spectrum/s2/ToggleButtonGroup";
import {Picker, PickerItem} from "@react-spectrum/s2/Picker";
import {StatusLight} from "@react-spectrum/s2/StatusLight";
import ZoomIn from "@react-spectrum/s2/icons/ZoomIn";
import ZoomOut from "@react-spectrum/s2/icons/ZoomOut";
import Model from "@react-spectrum/s2/icons/3D";
import {openPanel, loadInspector} from "./transport.js";
import {createStage} from "./stage.js";
import {Log} from "./log.jsx";

const root = document.getElementById("app");
const embedded = document.documentElement.classList.contains("compact");
let socket;
function send(event, options = {}) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({event, ...options}));
}

// Use the same no-store stylesheet URL and keep the previous rules in effect
// until the replacement loads. A second save supersedes any pending request.
function reloadStylesheet(target) {
  const panel = target === "panel";
  const doc = panel ? document : document.querySelector("#inspector iframe")?.contentDocument;
  const current = doc?.querySelector(panel ? 'link[href="/panel.css"]' : 'link[href="settings.css"]');
  if (!current) return;
  doc.head.querySelector("link[data-reloading]")?.remove();
  const next = current.cloneNode();
  next.dataset.reloading = "";
  next.addEventListener("load", () => {
    if (!next.isConnected) return;
    delete next.dataset.reloading;
    current.remove();
  }, {once:true});
  next.onerror = () => next.remove();
  current.after(next);
}

const initial = {status:"接続待ち", connected:false, device:"xl", actions:[], inspecting:false, context:null};

function update(state, {event, context, name, deviceInfo, status}) {
  switch (event) {
    case "deviceDidConnect":
      return {...initial, connected:true, status:"接続中", device:deviceInfo.size.columns === 9 ? "xl" : "plus"};
    case "deviceDidDisconnect":
      return {...initial, device:state.device, status:status ?? "未接続"};
    case "willAppear":
      return {...state, actions:[...state.actions, {context, name}],
        context:name === "play-pause" ? context : state.context ?? context};
    case "willDisappear": {
      const actions = state.actions.filter(action => action.context !== context);
      return {...state, actions, context:state.context === context ? actions[0]?.context ?? null : state.context};
    }
    case "inspect":
      return {...state, inspecting:true, context:context ?? state.context};
    case "log":
      return {...state, inspecting:false};
    default:
      return state;
  }
}

function Inspector({context, actions, dispatch, inspector, picker}) {
  const container = useRef(null);
  useLayoutEffect(() => {
    if (!context) return;
    const host = container.current;
    inspector.current = ({uuid, info, actionInfo}) => {
      if (actionInfo.context !== context) return;
      const frame = document.createElement("iframe");
      frame.title = "Media Controls 設定";
      frame.onload = () => {
        if (!frame.isConnected) return;
        for (const id of ["chrome-connection", "icue-settings", "chrome-setup"]) {
          frame.contentDocument.getElementById(id).hidden = true;
        }
        frame.contentWindow.connectElgatoStreamDeckSocket(location.port, uuid, "registerPropertyInspector",
          JSON.stringify(info), JSON.stringify(actionInfo));
      };
      loadInspector(frame);
      host.replaceChildren(frame);
    };
    send("inspect", {context});
    return () => {
      inspector.current = null;
      host.replaceChildren();
      send("closeInspector");
    };
  }, [context, inspector]);
  return <div id="settings">
    <Picker ref={picker} label="設定するアクション" value={context}
      onChange={context => dispatch({event:"inspect", context})}>
      {actions.map(({context, name}) => <PickerItem key={context} id={context}>{name}</PickerItem>)}
    </Picker>
    <div id="inspector" ref={container} />
  </div>;
}

function Panel() {
  const [state, dispatch] = useReducer(update, initial);
  const {connected, status, device, inspecting, context, actions} = state;
  const [view, setView] = useState("front");
  const [compact, setCompact] = useState(embedded);
  const stage = useRef(null), log = useRef(null), inspector = useRef(null), picker = useRef(null);
  const loading = view === "loading";
  useLayoutEffect(() => {
    if (embedded) {
      const html = document.documentElement;
      const observer = new MutationObserver(() => setCompact(html.classList.contains("compact")));
      observer.observe(html, {attributes:true, attributeFilter:["class"]});
    }
    stage.current = createStage(send, setView);
    socket = openPanel();
    socket.onmessage = ({data}) => {
      const frame = JSON.parse(data);
      if (frame.stylesheet) return reloadStylesheet(frame.stylesheet);
      if (frame.inspect) return inspector.current?.(frame.inspect);
      stage.current.display(frame);
      if (frame.direction === "toPlugin") {
        const {event, context, deviceInfo} = frame.message;
        dispatch({event, context, deviceInfo, name:frame.target});
      }
      log.current.record(frame);
    };
    socket.onclose = event => {
      stage.current.clear();
      dispatch({event:"deviceDidDisconnect", status:event.code === 1008 ? "別のタブで使用中" : "ホストに接続できません"});
    };
  }, []);

  function inspect(event) {
    const control = event.target.closest("button[data-context]");
    if (!control || control.disabled) return;
    event.preventDefault();
    // Touch long presses belong to the simulated device.
    if (event.nativeEvent.pointerType === "touch" || event.nativeEvent.sourceCapabilities?.firesTouchEvents) return;
    dispatch({event:"inspect", context:control.dataset.context});
    requestAnimationFrame(() => picker.current?.focus());
  }

  return <Provider locale="ja-JP" colorScheme={compact ? "light" : "dark"}>
    <div className="panel">
      <header hidden={compact && connected}>
        <h1>Stream Deck シミュレーター{embedded && "（ブラウザ内）"}</h1>
        <div role="status"><StatusLight variant={connected ? "positive" : "notice"}>{status}</StatusLight></div>
        <ActionButton isDisabled={socket?.readyState !== WebSocket.OPEN}
          onPress={() => send(connected ? "disconnect" : "connect")}>{connected ? "切断" : "再接続"}</ActionButton>
      </header>
      <main>
        <section className="device" aria-label="デバイス">
          <div className="toolbar">
            {!compact && <div className="device-name">
              {embedded ? <strong>Stream Deck + XL</strong> :
                <Picker aria-label="機種" value={device} isDisabled={!connected || loading}
                  onChange={mode => send("switchDevice", {mode})}>
                  <PickerItem id="plus">Stream Deck +</PickerItem>
                  <PickerItem id="xl">Stream Deck + XL</PickerItem>
                </Picker>}
            </div>}
            <ToggleButton id="zoom" aria-label="拡大表示" isSelected={view === "zoom"}
              isDisabled={loading || !connected} onChange={() => stage.current.zoom()}>
              {view === "zoom" ? <ZoomOut /> : <ZoomIn />}
            </ToggleButton>
            <ToggleButton id="view" aria-label="3D 表示" isSelected={view === "model"}
              isDisabled={loading} onChange={() => stage.current.toggleModel()}><Model /></ToggleButton>
          </div>
          <div id="stage" role="group" aria-label="デバイスの操作" onContextMenu={inspect}>
            <div className="deck">
              <img id="front" src={root.dataset.front} alt="" draggable={false} />
              <canvas id="model" tabIndex={0} aria-label="Stream Deck + XL の3Dモデル" aria-describedby="help" hidden />
              <div id="keys" />
              <div id="strip" />
              <div id="dials" />
            </div>
          </div>
          <p id="help" role="status">ホイールか ± で回転、クリックで押す。曲名の長押しで再生対象を切り替え。右クリックで設定。</p>
        </section>
        <section className="monitor" aria-label="通信と設定">
          <Log ref={log} embedded={embedded} hidden={inspecting}>
            <ToggleButtonGroup aria-label="表示内容" selectionMode="single" disallowEmptySelection
              selectedKeys={[inspecting ? "inspect" : "log"]} onSelectionChange={([event]) => dispatch({event})}>
              <ToggleButton id="log">{embedded ? "操作ログ" : "通信ログ"}</ToggleButton>
              <ToggleButton id="inspect" isDisabled={!connected}>アクション設定</ToggleButton>
            </ToggleButtonGroup>
          </Log>
          {inspecting && <Inspector {...{context, actions, dispatch, inspector, picker}} />}
        </section>
      </main>
    </div>
  </Provider>;
}

createRoot(root).render(<Panel />);
