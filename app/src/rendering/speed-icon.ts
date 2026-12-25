/** Shared artwork for the plugin and the browser simulator. */
export function speedIcon(iconKey:"rate-up"|"rate-down"):string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72">
        <rect width="72" height="72" rx="12" fill="#131c2d"/>
        <g fill="none" stroke="#59dcf5" stroke-width="6" stroke-linecap="round">
          <path d="M11 36a25 25 0 0 1 50 0M36 36l${iconKey==="rate-up"?12:-12} -12"/>
          <path d="M26 54h20${iconKey==="rate-up"?"M36 44v20":""}" stroke="white"/>
        </g></svg>`;
}
