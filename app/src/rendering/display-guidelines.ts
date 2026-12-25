// Elgato recommends no more than 10 visual updates per second per key / dial.
export const DISPLAY_UPDATE_INTERVAL_MS = 100;

export const SCROLL_HOLD_MS = 1500;
export const SCROLL_PIXELS_PER_SECOND = 30;

/** The plugin and the offline simulator share the same clock and pixel rounding. */
export function scrollOffsetAt(start:number,distance:number,scale=1):(now:number)=>number {
  const speed=SCROLL_PIXELS_PER_SECOND*scale;
  const cycle=SCROLL_HOLD_MS*2+distance/speed*1000;
  return now=>{
    const phase=Math.max(0,now-start)%cycle;
    return Math.min(distance,Math.max(0,Math.round((phase-SCROLL_HOLD_MS)/1000*speed)));
  };
}

// The timeline and progress bar share the bottom 35 px as one seek target.
export const SEEK_TOUCH_RECT = [0, 65, 200, 35] as const;
export function isSeekTouch(x:number,y:number):boolean {
  const [left,top,width,height]=SEEK_TOUCH_RECT;
  return x>=left&&x<left+width&&y>=top&&y<top+height;
}

// Keep both rasterizers aligned above the progress bar at y=128.
export function playbackTimeLayout(rowCount:number,withRate:boolean) {
  if(!withRate) return {rateTop:0,firstTop:rowCount===2?8:35,spacing:58};
  return {rateTop:rowCount===0?51:rowCount===1?17:4,firstTop:rowCount===2?32:53,spacing:47};
}
