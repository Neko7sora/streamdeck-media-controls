import {memo, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState} from "react";
import {ActionButton, Text} from "@react-spectrum/s2/ActionButton";
import {ToggleButton} from "@react-spectrum/s2/ToggleButton";
import {Picker, PickerItem} from "@react-spectrum/s2/Picker";
import {SearchField} from "@react-spectrum/s2/SearchField";
import Copy from "@react-spectrum/s2/icons/Copy";
import Delete from "@react-spectrum/s2/icons/Delete";
import Pause from "@react-spectrum/s2/icons/Pause";
import Play from "@react-spectrum/s2/icons/Play";

const directions = {
  toPlugin:["→", "ホスト → プラグイン"], fromPlugin:["←", "プラグイン → ホスト"],
  toInspector:["→ UI", "ホスト → 設定画面"], fromInspector:["← UI", "設定画面 → ホスト"]
};
const inputs = new Set(["keyDown", "keyUp", "dialDown", "dialUp", "dialRotate", "touchTap"]);
const focusEvents = new Set(["keyDown", "dialDown", "dialRotate", "touchTap", "deviceDidConnect"]);
const kinds = {all:"すべて", input:"操作のみ", toPlugin:"送信 →", fromPlugin:"受信 ←", ui:"設定画面"};

function matches({message, target, direction}, {kind, search}) {
  const query = search.trim().toLowerCase();
  if (query && !(message.event + " " + (target ?? "")).toLowerCase().includes(query)) return false;
  if (kind === "input") return inputs.has(message.event);
  if (kind === "ui") return direction.endsWith("Inspector");
  return kind === "all" || kind === direction;
}

const initial = {frames:[], rows:[], kind:"all", search:"", paused:false, selected:null};
function update(state, change) {
  if (change.frame) {
    if (state.paused) return state;
    const {frame} = change;
    const frames = [...state.frames.slice(-199), frame];
    const rows = state.frames.length === 200 ? state.rows.filter(row => row !== state.frames[0]) : state.rows;
    const visible = matches(frame, state);
    const next = visible ? [...rows, frame] : rows;
    const selected = visible && focusEvents.has(frame.message.event) ? frame :
      next.includes(state.selected) ? state.selected : next.at(-1);
    return {...state, frames, rows:next, selected};
  }
  if (change.clear) return {...state, frames:[], rows:[], selected:null};
  const next = {...state, ...change};
  if ("search" in change || "kind" in change) {
    next.rows = next.frames.filter(row => matches(row, next));
    if (!next.rows.includes(next.selected)) next.selected = next.rows.at(-1);
  }
  return next;
}

const Row = memo(function Row({frame, selected, dispatch}) {
  const {time, direction, target, message} = frame;
  const [arrow, label] = directions[direction];
  const date = new Date(time);
  const stamp = date.toTimeString().slice(0, 8) + "." + String(date.getMilliseconds()).padStart(3, "0");
  return <button className={"columns " + direction} title={label} aria-current={selected || undefined}
    onClick={() => dispatch({selected:frame})}>
    <span>{stamp}</span><span>{arrow}</span><span>{message.event}</span><span>{target ?? "—"}</span>
  </button>;
});

const Details = memo(function Details({message}) {
  const [label, setLabel] = useState("コピー");
  const json = useRef(null);
  useLayoutEffect(() => { json.current.scrollTop = 0; }, [message]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(message, null, 2));
      setLabel("コピー済み");
    } catch { setLabel("コピー失敗"); }
    setTimeout(() => setLabel("コピー"), 1500);
  }
  const preview = JSON.stringify(message, (_, value) => typeof value === "string" && value.length > 300
    ? value.slice(0, 72) + `… (${value.length} 文字)` : value, 2);
  return <div className="details">
    <div>
      <h2>JSON</h2>
      <ActionButton id="copy" isDisabled={!message} onPress={copy}><Copy /><Text>{label}</Text></ActionButton>
    </div>
    <pre ref={json} id="json" tabIndex={0}>{preview?.split(/("(?:\\.|[^"\\])*":?)/g).map((part, i) =>
      part.startsWith('"') ? <span key={i} className={part.endsWith(":") ? "property" : "string"}>{part}</span> : part
    )}</pre>
  </div>;
});

export function Log({ref, hidden, embedded, children}) {
  const [{frames, rows, selected, paused, kind, search}, dispatch] = useReducer(update, initial);
  const list = useRef(null), sequence = useRef(0), following = useRef(true);
  const showDevice = selected?.message.event === "deviceDidConnect";
  useImperativeHandle(ref, () => ({
    record(frame) { dispatch({frame:{...frame, id:++sequence.current}}); }
  }), []);
  useLayoutEffect(() => {
    const node = list.current;
    const last = rows.at(-1);
    if (!last || showDevice || paused) return;
    if (following.current || (last === selected && focusEvents.has(last.message.event))) {
      node.scrollTop = node.scrollHeight;
    }
  }, [rows, hidden]);
  useLayoutEffect(() => {
    const node = list.current;
    const row = node.querySelector("[aria-current]");
    if (row) node.scrollTop = row.offsetTop - node.offsetTop - node.clientHeight / 2;
  }, [kind, search]);
  useLayoutEffect(() => {
    const node = list.current;
    if (paused || showDevice) return;
    const observer = new ResizeObserver(() => {
      if (following.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [paused, showDevice]);
  return <>
    <div className="toolbar">
      {children}
      {!hidden && <div id="tools">
        <ToggleButton isSelected={paused} onChange={paused => dispatch({paused})}>
          {paused ? <Play /> : <Pause />}<Text>{paused ? "再開" : "一時停止"}</Text>
        </ToggleButton>
        <ActionButton onPress={() => dispatch({clear:true})}><Delete /><Text>クリア</Text></ActionButton>
      </div>}
    </div>
    <div id="log" hidden={hidden}>
      <div className="filters">
        <Picker aria-label="ログの種類" value={kind} onChange={kind => dispatch({kind})}>
          {Object.entries(kinds).map(([key, label]) => <PickerItem key={key} id={key}>{label}</PickerItem>)}
        </Picker>
        <SearchField aria-label="イベント・対象を検索" placeholder="イベント・対象を検索"
          value={search} onChange={search => dispatch({search})} />
        <span id="count" title="表示件数 / 保持件数">{rows.length} / {frames.length}</span>
      </div>
      <div className="columns headings"><span>時刻</span><span>方向</span><span>イベント</span><span>対象</span></div>
      <div id="frames" ref={list} aria-label={embedded ? "ブラウザ内のイベント" : "WebSocket メッセージ"}
        onScroll={({currentTarget:n}) => { following.current = n.scrollHeight - n.scrollTop - n.clientHeight < 8; }}>
        {!rows.length && <p id="empty">{frames.length ? "条件に一致する通信はありません" :
          paused ? "一時停止中" : "通信を待っています"}</p>}
        {rows.map(frame => <Row key={frame.id} frame={frame} selected={selected === frame} dispatch={dispatch} />)}
      </div>
      <Details message={selected?.message} />
    </div>
  </>;
}
