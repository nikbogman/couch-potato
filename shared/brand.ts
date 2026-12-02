// The app's name and mark, shared by the login page, the manifest and the client.
export const APP_NAME = "couch potato"; // always lower case, like the wordmark

/** The mark: an upright amber potato whose two eyes are a pause sign, high and right of centre (100-unit grid). Shown bare in the app; app icons put it on an ink tile. */
export const MARK = {
  potato: "M50 14C66 14 78 26 78 44C78 56 84 66 78 76C72 86 58 88 46 86C30 84 22 72 22 56C22 42 26 34 30 28C36 18 42 14 50 14Z",
  eyes: [
    { x: 50.4, y: 29.8 },
    { x: 58.6, y: 29.3 },
  ],
  eye: { w: 4.4, h: 10.2, r: 2.2 },
  /** The potato's bounding box, so it can be drawn edge to edge. */
  box: { x: 22, y: 14, w: 59, h: 73 },
  ink: "#0B0C0E",
  amber: "#F5B544",
};

/** The mark's glyph (grid units) as SVG markup, for the server-rendered pages and static icons. */
export const markPaths = () =>
  `<path d="${MARK.potato}" fill="${MARK.amber}"/><g fill="${MARK.ink}">${MARK.eyes.map((e) => `<rect x="${e.x}" y="${e.y}" width="${MARK.eye.w}" height="${MARK.eye.h}" rx="${MARK.eye.r}"/>`).join("")}</g>`;

/** The bare potato, `height` px tall, as SVG markup. */
export const markSvg = (height: number) => {
  const { x, y, w, h } = MARK.box;
  return `<svg width="${Math.round((height * w) / h)}" height="${height}" viewBox="${x} ${y} ${w} ${h}" aria-hidden="true">${markPaths()}</svg>`;
};
