/** Upload limit (backend PublicPhotoController::PHOTO_RULES, max:2048 KB). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Longest side after shrinking: far more than the card needs (about 300 x 370 px at print size). */
const MAX_SIDE = 1600;
/** The backend refuses photos smaller than this. */
export const MIN_SIDE = 200;

/**
 * Redraws every photo the browser can open as a JPEG of at most 1600 px, under 2 MB. Always, not only
 * for large files, because it:
 *  - keeps the upload small (a few hundred KB), so it finishes on a slow phone connection;
 *  - turns a phone photo the right way up (EXIF rotation) and drops its EXIF data (GPS location);
 *  - accepts any format the browser opens (HEIC on iPhone, WebP...) and never sends a giant picture.
 * If the browser cannot redraw it, a JPG or PNG under 2 MB is sent as it is and the server checks it.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  const sendAsIs = /^image\/(png|jpeg)$/.test(file.type) && file.size <= MAX_PHOTO_BYTES;

  let image: Drawable;
  try {
    image = await loadImage(file);
  } catch (err) {
    if (sendAsIs) return file;
    throw err;
  }

  try {
    const { width, height } = image;
    if (Math.min(width, height) < MIN_SIDE) {
      throw new PhotoError(
        `The photo is too small. It must be at least ${MIN_SIDE} x ${MIN_SIDE} pixels.`,
        `រូបថតតូចពេក។ ត្រូវមានយ៉ាងតិច ${MIN_SIDE} x ${MIN_SIDE} ភីកសែល។`,
      );
    }

    // Long side down to 1600 px, but the short side never below the minimum (a very wide photo).
    let scale = Math.min(1, Math.max(MAX_SIDE / Math.max(width, height), MIN_SIDE / Math.min(width, height)));
    // Lower the quality first, then the size, until it fits.
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      for (const quality of [0.9, 0.8, 0.7]) {
        const blob = await draw(image, w, h, quality);
        if (blob.size <= MAX_PHOTO_BYTES) {
          return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
        }
      }
      if (Math.min(w, h) * 0.8 < MIN_SIDE) break;
      scale *= 0.8;
    }
    throw new PhotoError("This photo could not be made smaller than 2 MB. Please choose another one.", "មិនអាចបង្រួមរូបថតនេះឱ្យតូចជាង 2 MB បានទេ។ សូមជ្រើសរើសរូបថតផ្សេង។");
  } catch (err) {
    // Out of memory or a canvas the phone refuses: the original may still be fine for the server.
    if (sendAsIs && !(err instanceof PhotoError)) return file;
    throw err;
  } finally {
    image.close?.();
  }
}

/** A problem with the chosen photo, in both languages (the page picks one with `t`). */
export class PhotoError extends Error {
  constructor(
    message: string,
    readonly km: string,
  ) {
    super(message);
  }
}

const CANNOT_OPEN = new PhotoError("This file could not be opened as a photo. Please choose a JPG or PNG image.", "មិនអាចបើកឯកសារនេះជារូបថតបានទេ។ សូមជ្រើសរើសរូបភាព JPG ឬ PNG។");

type Drawable = { width: number; height: number; source: CanvasImageSource; close?: () => void };

/** Opens the image the right way up (phone photos carry an EXIF rotation). */
async function loadImage(file: File): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { width: bmp.width, height: bmp.height, source: bmp, close: () => bmp.close() };
    } catch {
      // Fall back to <img> (older Safari, or a format createImageBitmap cannot open).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw CANNOT_OPEN;
    });
    return { width: img.naturalWidth, height: img.naturalHeight, source: img };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(image: Drawable, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  ctx.fillStyle = "#ffffff"; // transparent PNG areas become white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image.source, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Canvas could not be saved"))), "image/jpeg", quality));
}
