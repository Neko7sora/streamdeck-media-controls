import {EventEmitter} from "node:events";
import {vi} from "vitest";
import {stubProcess} from "../support/process.mjs";

function listener(onClose, closeAllConnections=()=>{}) {
  const server=new EventEmitter();
  server.close=callback=>{
    server.listening=false;
    onClose();
    callback?.();
  };
  server.closeAllConnections=closeAllConnections;
  queueMicrotask(()=>{server.listening=true;server.emit("listening");});
  return server;
}

// Exercise the real entry point without registering signal handlers on the test worker.
export async function startPlugin(t,sessions) {
  const driver={
    instances:[],commands:[],mediaKeys:[],audioRequests:[],inspectorReplies:[],
    current:sessions[0],sessions,chromeCloses:0,icueStarts:0,icueCloses:0,registrations:0
  };
  const lifecycle=new EventEmitter();
  stubProcess({once:lifecycle.once.bind(lifecycle)});
  t.onTestFinished(()=>{
    lifecycle.emit("exit");
    vi.useRealTimers();
  });
  vi.doMock(import("@elgato/streamdeck"),()=>({
    SingletonAction:class {actions=[];},
    action:()=>target=>target,
    default:{
      info:{application:{language:"ja"}},
      system:{onDidReceiveDeepLink(fn){driver.onDeepLink=fn;}},
      actions:{registerAction(action){driver.instances.push(action);}},
      ui:{
        get action(){return driver.inspectorAction;},
        onSendToPlugin(fn){driver.onSendToPlugin=fn;},
        async sendToPropertyInspector(payload){driver.inspectorReplies.push(payload);}
      },
      settings:{
        async getGlobalSettings(){return driver.globalSettings??{};},
        async setGlobalSettings(value){driver.globalSettings=value;},
        onDidReceiveGlobalSettings(fn){driver.onGlobalSettings=fn;return {dispose(){}};}
      },
      logger:{warn(){},error(){},info(){}},
      async connect(){}
    }
  }));
  vi.doMock(import("../../app/src/media/media-state.ts"),()=>({
    currentMedia(id="auto"){
      return id==="auto"?driver.current:driver.sessions.find(x=>x.session_id===id)??null;
    },
    availableSessions:()=>driver.sessions,
    audioTarget(id){
      driver.audioRequests.push(id);
      if(driver.audioById) return driver.audioById[id??"master"]??null;
      return "audio" in driver?driver.audio:{name:id,volume:0.5,muted:false};
    },
    audioTargets:()=>[],
    subscribe(){},
    subscribeChanges(fn){driver.onStateChanged=fn;},
    startMediaPolling:()=>()=>{}
  }));
  vi.doMock(import("../../app/src/native/native-client.ts"),()=>({
    async nativeCommand(command){driver.commands.push(command);await driver.command?.(command);}
  }));
  vi.doMock(import("../../app/src/native/windows-media.ts"),()=>({
    async sendMediaKey(command,count=1){driver.mediaKeys.push({command,count});}
  }));
  vi.doMock(import("../../app/src/chrome/chrome-server.ts"),()=>({
    PORT:39761,
    chromeConnectionStatus:()=>({state:"connected",lastSeen:123,sessions:0}),
    startChromeServer:()=>listener(()=>driver.chromeCloses++),
    async chromeCommand(...args){
      if(!driver.chromeCommands) throw Error("Unexpected Chrome command");
      driver.chromeCommands.push(args);
      await driver.chromeCommand?.(...args);
    }
  }));
  vi.doMock(import("../../app/src/chrome/chrome-registration.ts"),()=>({
    registerChromeHost(){
      driver.registrations++;
      return driver.registration??Promise.resolve({status:"registered",message:"Registered"});
    },
    stopChromeRegistration(){}
  }));
  vi.doMock(import("../../app/src/icue/icue-runtime.ts"),()=>({
    startIcueBridge(){
      driver.icueStarts++;
      driver.icueServer=listener(()=>driver.icueCloses++,()=>{driver.icueConnectionsClosed=true;});
      return {server:driver.icueServer,tokenFile:"test-token-path"};
    }
  }));
  vi.doMock(import("../../app/src/rendering/artwork.ts"),()=>({
    async sessionArtwork(media){await driver.artwork?.();return media?.artwork_data_url;},
    async applicationIcon(media){return media?.favicon_data_url??media?.app_icon_data_url;}
  }));
  await import("../../app/src/plugin.ts");
  // Skip the wall-clock wait between frames while exercising the actual display throttle.
  vi.useFakeTimers({toFake:["setTimeout","clearTimeout","performance"]});
  vi.setTimerTickMode("nextTimerAsync");
  return driver;
}
