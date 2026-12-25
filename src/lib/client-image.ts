const MAX_DIMENSION = 1280;
const QUALITY = 0.82;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Resizes and compresses image files in the browser before upload so QR pages
 * open rapidly over 4G inside Zalo's in-app browser.
 * Falls back cleanly to JPEG or original File when WebP/canvas decode fails.
 */
export async function compressImageFile(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return file;
  }

  try {
    const img = await loadImage(file);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    let targetW = srcW;
    let targetH = srcH;
    const longest = Math.max(srcW, srcH);
    if (longest > MAX_DIMENSION) {
      const ratio = MAX_DIMENSION / longest;
      targetW = Math.round(srcW * ratio);
      targetH = Math.round(srcH * ratio);
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Try WebP first, then fallback to JPEG (for older iOS/Zalo WebViews)
    let blob = await canvasToBlob(canvas, "image/webp", QUALITY);
    let ext = "webp";
    let mime = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", QUALITY);
      ext = "jpg";
      mime = "image/jpeg";
    }

    if (!blob || (blob.size >= file.size && longest <= MAX_DIMENSION)) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${baseName}.${ext}`, {
      type: mime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
