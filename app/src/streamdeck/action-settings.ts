import type {KeyAction,DialAction} from "@elgato/streamdeck";

export type Settings={mediaTarget?:string;audioTarget?:string;globalKeys?:boolean;dialMode?:string;seekStep?:number;scrollText?:boolean;
  showTitle?:boolean;showArtist?:boolean;showArtwork?:boolean;showAppIcon?:boolean;showStatus?:boolean;
  showPosition?:boolean;showDuration?:boolean;showProgress?:boolean;showDialInfo?:boolean;
  showPiP?:boolean;showSeekAmount?:boolean;showTimeLabels?:boolean;
  showControlIcon?:boolean;showTarget?:boolean;showScope?:boolean;showVolume?:boolean;showVolumeBar?:boolean};
export type Instance=KeyAction<Settings>|DialAction<Settings>;

export const UUID="dev.n7s.media-controls";

export function seekStep({seekStep}:Settings):number {
  return typeof seekStep==="number"&&Number.isFinite(seekStep)&&seekStep>=1&&seekStep<=60?seekStep:5;
}
