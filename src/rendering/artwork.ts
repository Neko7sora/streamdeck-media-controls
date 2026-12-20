import sharp from "sharp";
import { createHash } from "node:crypto";
import { safeImage, type MediaItem } from "../media/media-model.js";
import { t } from "../localization.js";

sharp.cache({memory:8, files:0, items:16});
sharp.concurrency(1);

type ImageField = "artwork_data_url" | "fallback_artwork_data_url" | "favicon_data_url" | "app_icon_data_url";
type ImageSource = {data:string; hash:string};
// Share validation and hashing across sizes without keeping a snapshot alive.
const sources = new WeakMap<MediaItem, Partial<Record<ImageField, ImageSource>>>();

function checkedSource(data:unknown): ImageSource | undefined {
  const safe = safeImage(data);
  if (safe) return {data:safe, hash:createHash("sha256").update(safe).digest("hex")};
}

function mediaImage(media:MediaItem|null, field:ImageField, size:number, height?:number) {
  if (!media) return;
  const data = media[field];
  let fields = sources.get(media);
  if (!data) {
    if (fields) delete fields[field];
    return;
  }
  if (!fields) {fields = {}; sources.set(media,fields);}
  if (fields[field]?.data !== data) fields[field] = checkedSource(data);
  return resizedArtwork(fields[field],size,height);
}

/** A broken favicon must not hide a working application icon. */
export async function applicationIcon(media: MediaItem | null, size = 32): Promise<string | undefined> {
  return (await mediaImage(media,"favicon_data_url",size,size)) ?? (await mediaImage(media,"app_icon_data_url",size,size));
}

export async function sessionArtwork(media:MediaItem|null,size=144, height?:number):Promise<string|undefined> {
  return (await mediaImage(media,"artwork_data_url",size,height)) ?? (await mediaImage(media,"fallback_artwork_data_url",size,height))
    ?? (media?.artwork_loading?await artworkLoadingImage(t("artwork.loading"),height ?? size):undefined);
}
const loadingImages = new Map<string, Promise<string>>();
/** Keys reserve room for metadata; small dial images use the full artwork area. */
export function artworkLoadingImage(label: string, size = 144): Promise<string> {
  const key = JSON.stringify([label,size]);
  let image = loadingImages.get(key);
  if (!image) {
    const escaped = label.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
    const dial = size <= 72;
    const cy = dial ? 52 : 25, radius = dial ? 28 : 13;
    const pending = sharp(Buffer.from(`<svg width="${size}" height="${size}" viewBox="0 0 144 144"><rect width="144" height="144" fill="#101018"/><circle cx="72" cy="${cy}" r="${radius}" fill="none" stroke="#384355" stroke-width="4"/><path d="M72 ${cy-radius} A${radius} ${radius} 0 0 1 ${72+radius} ${cy}" fill="none" stroke="#75cfff" stroke-width="4" stroke-linecap="round"/><text x="72" y="${dial ? 124 : 62}" text-anchor="middle" font-family="sans-serif" font-size="${dial ? 32 : 20}" fill="#e7f5ff">${escaped}</text></svg>`)).png().toBuffer().then(bytes => `data:image/png;base64,${bytes.toString("base64")}`);
    image = pending.catch(error => {
      if (loadingImages.get(key) === image) loadingImages.delete(key);
      throw error;
    });
    loadingImages.set(key,image);
  }
  return image;
}
async function fittedArtwork(image: ReturnType<typeof sharp>, width: number, height: number): Promise<Buffer> {
  const fitted = await image.resize(width,height,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
  if (width===height || fitted.info.height===height) return fitted.data;
  const extra=height-fitted.info.height;
  return sharp(fitted.data).extend({left:0,right:0,top:Math.floor(extra/2),bottom:Math.ceil(extra/2),background:"#00000000"}).png().toBuffer();
}

export function artwork(data: unknown, size = 144, height?: number): Promise<string | undefined> {
  return resizedArtwork(checkedSource(data),size,height);
}

const cache = new Map<string, Promise<string | undefined>>();
/** Decode before sending to Stream Deck; disallow SVG, animation and pixel bombs. */
async function resizedArtwork(source: ImageSource | undefined, size:number, height?:number): Promise<string | undefined> {
  if (!source) return undefined;
  const key = `${height ?? "auto"}:${size}:${source.hash}`;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const result = (async () => {
    try {
      const input = Buffer.from(source.data.slice(source.data.indexOf(",")+1),"base64");
      const png=input.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const jpeg=input[0]===255&&input[1]===216&&input[2]===255;
      const webp=input.toString("ascii",0,4)==="RIFF"&&input.toString("ascii",8,12)==="WEBP";
      if(!png&&!jpeg&&!webp) return undefined;
      const image = sharp(input,{limitInputPixels:16_777_216,failOn:"warning",animated:false});
      const meta = await image.metadata();
      if (!["png","jpeg","webp"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1) return undefined;
      if (height === undefined || height < size) {
        const bytes = await fittedArtwork(image,size,height ?? size);
        return `data:image/png;base64,${bytes.toString("base64")}`;
      }
      const output = image.resize(size,height,{fit:"contain",background:"#101018"});
      const bytes = await output.png().toBuffer();
      return `data:image/png;base64,${bytes.toString("base64")}`;
    } catch {return undefined;}
  })();
  cache.set(key,result);
  if (cache.size > 48) cache.delete(cache.keys().next().value!);
  return result;
}
