import sharp from "sharp";

// Render each demo cover once and send it through the normal media pipeline.
async function track(title, sky, horizon, sun, x) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/>
    </linearGradient>
    <rect width="144" height="144" fill="url(#sky)"/>
    <circle cx="${x}" cy="31" r="21" fill="${sun}"/>
    <path fill="#32285a" d="M0 47L24 36L66 56L117 33L144 46V144H0Z"/>
    <path fill="#14142e" d="M0 36L75 67L144 42V144H0Z"/>
    <path fill="${horizon}" d="M72 65L48 144H13Z M72 65L96 144H131Z"/>
  </svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return {title, artwork_data_url:"data:image/png;base64," + png.toString("base64")};
}
export const tracks = await Promise.all([
  track("Night Drive", "#5825aa", "#ff5388", "#ffcb72", 109),
  track("Afterglow", "#db4152", "#ffbc57", "#fff2ba", 72),
  track("Blue Hour", "#09438e", "#22efcc", "#c9ffff", 104)
]);
