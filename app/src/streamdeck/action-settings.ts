import type {KeyAction,DialAction} from "@elgato/streamdeck";

export type Settings={mediaTarget?:string;audioTarget?:string;globalKeys?:boolean;dialMode?:string;speedKey?:boolean;speedStep?:number;seekStep?:number;scrollText?:boolean;
  showTitle?:boolean;showArtist?:boolean;showArtwork?:boolean;showAppIcon?:boolean;showStatus?:boolean;
  showPosition?:boolean;showDuration?:boolean;showProgress?:boolean;showDialInfo?:boolean;
  showPiP?:boolean;showSeekAmount?:boolean;showTimeLabels?:boolean;showPlaybackRate?:boolean;
  showControlIcon?:boolean;showTarget?:boolean;showScope?:boolean;showVolume?:boolean;showVolumeBar?:boolean};
export type Instance=KeyAction<Settings>|DialAction<Settings>;

export const UUID="dev.n7s.media-controls";

// Send integer hundredths to keep repeated fractional steps stable.
export function speedStepHundredths({speedStep}:Settings):number {
  return typeof speedStep==="number"&&[0.05,0.1,0.2,0.25,0.5,1].includes(speedStep)?Math.round(speedStep*100):25;
}

export function seekStep({seekStep}:Settings):number {
  return typeof seekStep==="number"&&Number.isFinite(seekStep)&&seekStep>=1&&seekStep<=60?seekStep:5;
}
