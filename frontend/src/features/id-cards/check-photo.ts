import type { FaceDetector } from "@mediapipe/tasks-vision";
import { loadImage, PhotoError, shrinkPhoto, tooSmall } from "./shrink-photo";

/*
 * Is this photo good enough for an ID card? Checked in the browser before upload, and again before a card is
 * printed, exported or downloaded (photos uploaded before the check existed). The photo never leaves our system:
 * the face detector and its model are served from our own site.
 *
 * The server only checks the file and its size (PublicPhotoController::PHOTO_RULES), so this stops ordinary
 * wrong photos, not someone who calls the API by hand.
 */

/** Smallest photo accepted (backend PHOTO_RULES uses the same numbers). The card prints it at about 440 x 560 px. */
export const MIN_PHOTO = { width: 600, height: 800 };
/** How sure the detector must be that it sees a face (0 to 1). */
const MIN_FACE_SCORE = 0.75;
/** A second face only counts when it is this big next to the first (ignores patterns in the background). */
const OTHER_FACE_RATIO = 0.35;
/** The face must be at least this part of the photo's width, or it is a full-body or far-away picture. */
const MIN_FACE_WIDTH = 0.2;
/** How far the nose may be off the middle of the eyes, as a part of the eye distance (turned head). */
const MAX_TURN = 0.3;
/** Below this the face is blurred. Variance of the Laplacian of the face, drawn 256 px wide. */
const MIN_SHARPNESS = 35;
/** How long to wait for the face detector (about 4 MB to download the first time) before saying the internet is too slow. */
const DETECTOR_TIMEOUT_MS = 60_000;

const BAD = {
  noFace: new PhotoError("No human face was found. Upload a clear photo of your own face, looking at the camera.", "រកមិនឃើញមុខមនុស្សទេ។ សូមបញ្ចូលរូបថតមុខរបស់អ្នកឱ្យច្បាស់ ដោយមើលចំកាមេរ៉ា។"),
  manyFaces: new PhotoError("More than one face was found. Upload a photo of only one person.", "មានមុខលើសពីមួយក្នុងរូបថត។ សូមបញ្ចូលរូបថតដែលមានមនុស្សតែម្នាក់។"),
  farFace: new PhotoError("The face is too small in the photo. Upload a head-and-shoulders photo.", "មុខក្នុងរូបថតតូចពេក។ សូមបញ្ចូលរូបថតពាក់កណ្តាលខ្លួន។"),
  turned: new PhotoError("Look straight at the camera, with your head not turned.", "សូមមើលចំកាមេរ៉ា ដោយមិនបែរមុខ។"),
  blurred: new PhotoError("The photo is blurred. Upload a sharp, clear photo.", "រូបថតព្រិល។ សូមបញ្ចូលរូបថតដែលច្បាស់។"),
  slow: new PhotoError("Your internet is too slow to check the photo. Move to a better connection (Wi-Fi) and try again.", "អ៊ីនធឺណិតរបស់អ្នកយឺតពេក មិនអាចពិនិត្យរូបថតបានទេ។ សូមប្រើអ៊ីនធឺណិតល្អជាងនេះ (Wi-Fi) ហើយព្យាយាមម្តងទៀត។", false),
  offline: new PhotoError("The photo could not be checked because part of the page did not load. Check your internet connection and try again.", "មិនអាចពិនិត្យរូបថតបានទេ ព្រោះទំព័រផ្ទុកមិនបានពេញលេញ។ សូមពិនិត្យអ៊ីនធឺណិត ហើយព្យាយាមម្តងទៀត។", false),
  unsupported: new PhotoError("This phone or browser cannot check photos. Update your browser, open this page in Chrome or Safari, or use another phone.", "ទូរស័ព្ទ ឬកម្មវិធីរុករកនេះមិនអាចពិនិត្យរូបថតបានទេ។ សូមធ្វើបច្ចុប្បន្នភាពកម្មវិធីរុករក បើកទំព័រនេះក្នុង Chrome ឬ Safari ឬប្រើទូរស័ព្ទផ្សេង។", false),
};

let detector: Promise<FaceDetector> | null = null;

/** Loaded once, on the first photo: the library and its files are several MB, so pages do not carry them. */
function loadDetector(): Promise<FaceDetector> {
  detector ??= (async () => {
    const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/mediapipe/blaze_face_short_range.tflite" },
      runningMode: "IMAGE",
    });
  })();
  // A failed download must not stick: the next photo tries again.
  detector.catch(() => (detector = null));
  return detector;
}

/** Starts the download before a photo is chosen, so the student waits less. A failure is reported by checkPhoto. */
export function preloadPhotoCheck(): void {
  loadDetector().catch(() => undefined);
}

/** The detector, or a PhotoError saying why this phone does not get it. */
async function readyDetector(): Promise<FaceDetector> {
  if (typeof WebAssembly === "undefined") throw BAD.unsupported;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // After the time limit the download goes on, so the next try is faster.
    return await Promise.race([
      loadDetector(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(BAD.slow), DETECTOR_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    if (err instanceof PhotoError) throw err;
    console.error("The face detector could not start.", err);
    // An old browser downloads the file but cannot run it; anything else is a download that failed.
    throw /CompileError|LinkError/.test(String(err)) ? BAD.unsupported : BAD.offline;
  } finally {
    clearTimeout(timer);
  }
}

/** A chosen photo made ready for upload: shrunk, then checked. Throws a PhotoError saying what is wrong with it. */
export async function prepareCardPhoto(picked: File): Promise<File> {
  const ready = await shrinkPhoto(picked, MIN_PHOTO);
  await checkPhoto(ready);
  return ready;
}

/**
 * Throws a PhotoError saying what is wrong with the photo (a file, or a data URL of a stored photo).
 * A photo that cannot be checked is refused too, so a broken check never lets any picture through.
 */
export async function checkPhoto(photo: Blob | string): Promise<void> {
  const image = await loadImage(typeof photo === "string" ? await (await fetch(photo)).blob() : photo);

  try {
    if (image.width < MIN_PHOTO.width || image.height < MIN_PHOTO.height) throw tooSmall(image, MIN_PHOTO);

    const faces = await readyDetector();
    let detections;
    try {
      detections = faces.detect(image.source).detections;
    } catch (err) {
      console.error("The face detector could not read the photo.", err);
      throw BAD.unsupported;
    }
    const found = detections
      .filter((d) => d.boundingBox && (d.categories[0]?.score ?? 0) >= MIN_FACE_SCORE)
      .sort((a, b) => b.boundingBox!.width - a.boundingBox!.width);
    const face = found[0];
    if (!face) throw BAD.noFace;
    const box = face.boundingBox!;
    if (found[1] && found[1].boundingBox!.width >= box.width * OTHER_FACE_RATIO) throw BAD.manyFaces;
    if (box.width < image.width * MIN_FACE_WIDTH) throw BAD.farFace;

    // Keypoints: right eye, left eye, nose tip, ... (positions as parts of the photo).
    const [rightEye, leftEye, nose] = face.keypoints;
    if (rightEye && leftEye && nose) {
      const eyes = Math.abs(leftEye.x - rightEye.x);
      if (Math.abs(nose.x - (leftEye.x + rightEye.x) / 2) > eyes * MAX_TURN) throw BAD.turned;
    }

    if (sharpness(image, box) < MIN_SHARPNESS) throw BAD.blurred;
  } finally {
    image.close?.();
  }
}

/** How much fine detail the face has: a blurred photo has soft edges, so the Laplacian hardly varies. */
function sharpness(image: Awaited<ReturnType<typeof loadImage>>, box: { originX: number; originY: number; width: number; height: number }): number {
  const x = Math.max(0, box.originX);
  const y = Math.max(0, box.originY);
  const w = Math.min(box.width, image.width - x);
  const h = Math.min(box.height, image.height - y);
  // Always the same width, so the number means the same for every photo size.
  const width = 256;
  const height = Math.max(3, Math.round((h / w) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw BAD.unsupported;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image.source, x, y, w, h, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];

  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let row = 1; row < height - 1; row++) {
    for (let col = 1; col < width - 1; col++) {
      const i = row * width + col;
      const edge = grey[i - 1] + grey[i + 1] + grey[i - width] + grey[i + width] - 4 * grey[i];
      sum += edge;
      squares += edge * edge;
      count++;
    }
  }
  const mean = sum / count;
  return squares / count - mean * mean;
}
