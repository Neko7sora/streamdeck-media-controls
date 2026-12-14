import {useState, useSyncExternalStore} from "react";
import {createRoot} from "react-dom/client";
import {Provider} from "@react-spectrum/s2/Provider";
import {ActionButton, Text} from "@react-spectrum/s2/ActionButton";
import {Button} from "@react-spectrum/s2/Button";
import {LinkButton} from "@react-spectrum/s2/LinkButton";
import {Link} from "@react-spectrum/s2/Link";
import {Dialog, DialogTrigger, Heading, Content} from "@react-spectrum/s2/Dialog";
import {Accordion, AccordionItem, AccordionItemTitle, AccordionItemPanel} from "@react-spectrum/s2/Accordion";
import Download from "@react-spectrum/s2/icons/Download";
import OpenIn from "@react-spectrum/s2/icons/OpenIn";
import FullScreen from "@react-spectrum/s2/icons/FullScreen";
import FullScreenExit from "@react-spectrum/s2/icons/FullScreenExit";

import {marketplace, repo} from "./links.js";

const compact = matchMedia("(max-width: 1040px)");
function subscribe(listener) {
  compact.addEventListener("change", listener);
  return () => compact.removeEventListener("change", listener);
}

function Guide({size}) {
  return <DialogTrigger>
    {size
      ? <Button size={size} fillStyle="outline">使い方を見る</Button>
      : <ActionButton isQuiet>使い方</ActionButton>}
    <Dialog isDismissible>
      <Heading slot="title">使い方</Heading>
      <Content>
        <div className="instructions">
          <ol>
            <li><Link href={marketplace}>Elgato Marketplace ↗</Link> から Media Controls をインストールします。</li>
            <li>Stream Deck アプリで「Media Controls」を開き、「Play / Pause」を空いているキーにドラッグします。</li>
            <li>音楽や動画を再生し、キーを押して一時停止と再生を試します。複数のアプリを使うときは、キーの設定で再生対象を選べます。</li>
          </ol>
          <p>シミュレーターでは、テスト用の再生情報を操作します。音は鳴らず、パソコンの音量にも影響しません。ダイヤルは ± またはホイールで回せます。</p>
        </div>
      </Content>
    </Dialog>
  </DialogTrigger>;
}

const questions = [
  ["必要な環境は？", "Windows 11 以降（x64）または macOS 13 以降に対応しています。Mac では Intel 搭載モデルと Apple Silicon 搭載モデルのどちらでも使えます。Stream Deck アプリ 7.1 以降が必要です。ダイヤル操作には Stream Deck + を使います。"],
  ["どのアプリを操作できますか？", "Windows ではシステムに再生情報を提供するアプリ、macOS では Music と Spotify に対応します。macOS の音量調整はシステム出力が対象です。"],
  ["Chrome 拡張は必要ですか？", "任意です。Chrome 111 以降で利用できます。macOS では拡張機能 1.1.0 以降が必要です。拡張機能の ID をコピーし、Media Controls の設定に貼り付けて「Chrome 連携を登録」を押します。拡張機能で送信を有効にして保存し、再生ページを再読み込みしてください。"],
];

function FAQ() {
  return <DialogTrigger>
    <ActionButton isQuiet aria-label="よくある質問">
      <Text><span className="long-label">よくある質問</span><span className="short-label">FAQ</span></Text>
    </ActionButton>
    <Dialog isDismissible>
      <Heading slot="title">よくある質問</Heading>
      <Content>
        <Accordion defaultExpandedKeys={[questions[0][0]]}>
          {questions.map(([title, answer]) =>
            <AccordionItem key={title} id={title}>
              <AccordionItemTitle>{title}</AccordionItemTitle>
              <AccordionItemPanel>{answer}</AccordionItemPanel>
            </AccordionItem>
          )}
        </Accordion>
        <p><Link href={repo + "/blob/main/docs/faq.ja.md"}>すべての質問を見る ↗</Link></p>
      </Content>
    </Dialog>
  </DialogTrigger>;
}

function Navigation() {
  const small = useSyncExternalStore(subscribe, () => compact.matches);
  return <nav>
    <Guide />
    <FAQ />
    <LinkButton href={repo} fillStyle="outline">
      <Text>GitHub</Text>{!small && <OpenIn />}
    </LinkButton>
  </nav>;
}

function Installation() {
  const small = useSyncExternalStore(subscribe, () => compact.matches);
  const size = small ? "M" : "XL";
  return <div className="actions">
    <LinkButton variant="accent" size={size} href={marketplace}>
      <Download /><Text>Elgato Marketplaceからインストール</Text>
    </LinkButton>
    <Guide size={size} />
  </div>;
}

const frame = document.querySelector("figure iframe");
frame.srcdoc = simulatorDocument;

function SimulatorControls() {
  const [expanded, setExpanded] = useState(false);
  function toggle() {
    const active = !expanded;
    frame.closest("figure").classList.toggle("expanded", active);
    frame.contentDocument.documentElement.classList.toggle("compact", !active);
    for (const element of document.querySelectorAll(".site header, .site section, .site footer")) {
      element.inert = active;
    }
    setExpanded(active);
  }

  return <ActionButton id="expand" aria-expanded={expanded} isQuiet
    staticColor={expanded ? "white" : undefined} onPress={toggle}>
    {expanded ? <FullScreenExit /> : <FullScreen />}
    <Text>{expanded ? "紹介ページに戻る" : "操作ログ・設定を開く"}</Text>
  </ActionButton>;
}

// Classic scripts keep the Astro page interactive even over file://.
function mount(id, component) {
  createRoot(document.getElementById(id)).render(
    <Provider locale="ja-JP" colorScheme="light">{component}</Provider>
  );
}
mount("navigation", <Navigation />);
mount("installation", <Installation />);
mount("simulator-controls", <SimulatorControls />);
