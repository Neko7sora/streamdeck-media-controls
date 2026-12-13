// Millimetres in the STEP front plane, centred on the chassis, +Y up, +Z out.
export const width = 140.1, height = 135.6;
export const columnX = i => (i - 1.5) * 29.5;
export const keyY = row => 45.832 - row * 21.5;
export const stripY = -2.768, dialY = -38.948;
export const depth = {keys:1.68, strip:0, dials:12.784};
