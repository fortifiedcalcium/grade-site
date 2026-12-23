/* Turns the picture a student picks into a small square WebP picture, on their own device: only the result is ever sent. Drawing it again
   also drops what a phone hides in a photo (where and when it was taken). The limits match student_photos in supabase/schema.sql.
   Safari can show WebP but not make it (it hands back a PNG instead), so there the picture is saved as a JPEG. */
export const PHOTO_SIZE = 256;
export const PHOTO_MAX_CHARS = 80000;
export const isPhoto = (v) => typeof v === "string" && v.length <= PHOTO_MAX_CHARS && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);

/* The largest centred square of a w x h picture. */
export function centerSquare(w, h) {
  const side = Math.min(w, h);
  return { x: (w - side) / 2, y: (h - side) / 2, side };
}

const readFile = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error("Could not read that file."));
  r.readAsDataURL(file);
});
const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error("That file could not be opened as a picture. Use a JPG or PNG."));
  img.src = src;
});

export async function shrinkPhoto(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("That picture is too large. Choose one under 25 MB.");
  const img = await loadImage(await readFile(file));   // a data: address, which the site's security policy allows
  const { x, y, side } = centerSquare(img.naturalWidth, img.naturalHeight);
  if (!side) throw new Error("That file could not be opened as a picture. Use a JPG or PNG.");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIZE;
  const g = canvas.getContext("2d");
  g.fillStyle = "#ffffff";   // behind see-through PNGs
  g.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE);
  g.imageSmoothingQuality = "high";
  g.drawImage(img, x, y, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  return encodePhoto((type, quality) => canvas.toDataURL(type, quality));
}

/* WebP first; JPEG where the browser cannot make WebP. encode(type, quality) is canvas.toDataURL. */
export function encodePhoto(encode) {
  for (const type of ["image/webp", "image/jpeg"]) {
    for (const quality of [0.82, 0.65, 0.45]) {
      const out = encode(type, quality);
      if (isPhoto(out)) return out;
      if (!out.startsWith("data:" + type)) break;   // this browser cannot make this type
    }
  }
  throw new Error("That picture could not be made small enough. Try another one.");
}
