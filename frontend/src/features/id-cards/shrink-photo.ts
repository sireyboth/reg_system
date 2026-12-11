/** Upload limit (backend PublicPhotoController::PHOTO_RULES, max:2048 KB). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** Longest side after shrinking: far more than the card needs (about 300 x 370 px at print size). */
const MAX_SIDE = 1600;
/** The backend refuses photos smaller than this. */
export const MIN_SIDE = 200;

/**
 * Returns the photo unchanged if it is already a JPG or PNG under 2 MB; otherwise redraws it as a
 * JPEG, scaled down and compressed until it fits. Any image the browser can open is accepted, so a
 * large phone photo (including HEIC on iPhone) becomes a small JPEG.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  if (/^image\/(png|jpeg)$/.test(file.type) && file.size <= MAX_PHOTO_BYTES) return file;

  const bitmap = await loadImage(file);
  try {
    const { width, height } = bitmap;
    if (Math.min(width, height) < MIN_SIDE) throw new PhotoError(`The photo is too small. It must be at least ${MIN_SIDE} x ${MIN_SIDE} pixels.`);

    let scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    // Lower the quality first, then the size, until it fits.
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      for (const quality of [0.9, 0.8, 0.7]) {
        const blob = await draw(bitmap, w, h, quality);
        if (blob.size <= MAX_PHOTO_BYTES) {
          return new File([blob], file.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
        }
      }
      if (Math.min(w, h) * 0.8 < MIN_SIDE) break;
      scale *= 0.8;
    }
    throw new PhotoError("This photo could not be made smaller than 2 MB. Please choose another one.");
  } finally {
    bitmap.close?.();
  }
}

export class PhotoError extends Error {}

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
      throw new PhotoError("This file could not be opened as a photo. Please choose a JPG or PNG image.");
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
  if (!ctx) throw new PhotoError("Your browser could not resize the photo. Please choose one under 2 MB.");
  ctx.fillStyle = "#ffffff"; // transparent PNG areas become white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image.source, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PhotoError("The photo could not be resized."))), "image/jpeg", quality),
  );
}
