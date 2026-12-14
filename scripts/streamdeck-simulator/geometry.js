// Millimetres in the STEP front plane, centred on the chassis, +Y up, +Z out.
export const width = 140.1, height = 135.6;
export const columnX = i => (i - 1.5) * 29.5;
export const keyY = row => 45.832 - row * 21.5;
export const stripY = -2.768, dialY = -38.948;
export const depth = {keys:1.68, strip:0, dials:12.784};

export const plus = {width, height, columnX, keyY, stripY, dialY, depth,
  columns:4, rows:2, dials:4, pitch:29.5, keySize:18.5, stripWidth:108.2};
export const xl = {
  width:205, height:183, columns:9, rows:4, dials:6, pitch:28.6,
  columnX:i => (i-4)*19.308, keyY:row => 68.852-row*19.308,
  keySize:16.308, stripWidth:161.4, stripY:-16.468, dialY:-58.518,
  depth:{keys:1.768, strip:-.03, dials:13.565}
};
