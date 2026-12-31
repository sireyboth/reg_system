/** Upload limit (backend PublicPhotoController::PHOTO_RULES, max:2048 KB). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Longest side after shrinking: far more than the card needs (about 300 x 370 px at print size). */
const MAX_SIDE = 1600;
/** Smallest picture accepted when the caller asks for no other size (an ID card photo needs more: check-photo.ts). */
const SMALLEST = { width: 200, height: 200 };

/**
 * Redraws every photo the browser can open as a JPEG of at most 1600 px, under 2 MB. Always, not only
 * for large files, because it:
 *  - keeps the upload small (a few hundred KB), so it finishes on a slow phone connection;
 *  - turns a phone photo the right way up (EXIF rotation) and drops its EXIF data (GPS location);
 *  - accepts any format the browser opens (HEIC on iPhone, WebP...) and never sends a giant picture.
 * If the browser cannot redraw it, a JPG or PNG under 2 MB is sent as it is and the server checks it.
 * It never makes a photo smaller than `min`, and refuses one that is smaller already.
 */
export async function shrinkPhoto(file: File, min = SMALLEST): Promise<File> {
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
    if (width < min.width || height < min.height) throw tooSmall({ width, height }, min);

    // Long side down to 1600 px, but never below the minimum: a wide 4000 x 1800 photo would become 1600 x 720.
    const smallestScale = Math.max(min.width / width, min.height / height);
    let scale = Math.min(1, Math.max(MAX_SIDE / Math.max(width, height), smallestScale));
    // Lower the quality first, then the size, until it fits.
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.ceil(width * scale);
      const h = Math.ceil(height * scale);
      for (const quality of [0.9, 0.8, 0.7]) {
        const blob = await draw(image, w, h, quality);
        if (blob.size <= MAX_PHOTO_BYTES) {
          return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
        }
      }
      if (scale * 0.8 < smallestScale) break;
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

/**
 * A problem with a photo, in both languages (the page picks one with `t`). `aboutPhoto` is false when the photo
 * may be fine and only the internet or the browser failed: trying again can help, another photo does not.
 */
export class PhotoError extends Error {
  constructor(
    message: string,
    readonly km: string,
    readonly aboutPhoto = true,
  ) {
    super(message);
  }
}

/** Says the size the photo has and the size it needs, so the student knows how far off it is. */
export function tooSmall(size: { width: number; height: number }, min: { width: number; height: number }): PhotoError {
  return new PhotoError(
    `The photo is too small: it is ${size.width} x ${size.height} pixels and must be at least ${min.width} x ${min.height}. Use the original photo from the camera, not a screenshot or a photo saved from a chat.`,
    `រូបថតតូចពេក៖ មានទំហំ ${size.width} x ${size.height} ភីកសែល ប៉ុន្តែត្រូវមានយ៉ាងតិច ${min.width} x ${min.height}។ សូមប្រើរូបថតដើមពីកាមេរ៉ា មិនមែនរូបថតអេក្រង់ ឬរូបដែលរក្សាទុកពីការឆាតទេ។`,
  );
}

const CANNOT_OPEN = new PhotoError("This file could not be opened as a photo. Please choose a JPG or PNG image.", "មិនអាចបើកឯកសារនេះជារូបថតបានទេ។ សូមជ្រើសរើសរូបភាព JPG ឬ PNG។");

type Drawable = { width: number; height: number; source: ImageBitmap | HTMLImageElement; close?: () => void };

/** Opens the image the right way up (phone photos carry an EXIF rotation). */
export async function loadImage(file: Blob): Promise<Drawable> {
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
