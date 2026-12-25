import crypto from "crypto";
import fs from "fs";
import path from "path";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
};

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR || path.join(process.cwd(), "data", "uploads");
}

function ensureUploadDir(): string {
  const dir = path.resolve(/* turbopackIgnore: true */ getUploadDir());
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function isAllowedImageMime(mime: string): boolean {
  return Boolean(ALLOWED_MIME_EXT[mime.toLowerCase()]);
}

function resolveSafeUploadPath(storageFilename: string): string {
  const baseDir = ensureUploadDir();
  const safeName = path.basename(storageFilename);
  const fullPath = path.resolve(baseDir, safeName);
  if (!fullPath.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid storage path");
  }
  return fullPath;
}

export function saveUploadBuffer(
  buffer: Buffer,
  mimeType: string
): { storageFilename: string; normalizedMime: string; sizeBytes: number } {
  const lowerMime = mimeType.toLowerCase();
  const ext = ALLOWED_MIME_EXT[lowerMime];
  if (!ext) {
    throw new Error("Định dạng ảnh không được hỗ trợ (chỉ nhận JPG, PNG, WebP, GIF)");
  }
  if (buffer.length === 0) {
    throw new Error("Tệp ảnh trống");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("Kích thước ảnh vượt quá giới hạn 5 MB");
  }

  const normalizedMime = lowerMime === "image/jpg" ? "image/jpeg" : lowerMime;
  const storageFilename = `${crypto.randomUUID()}.${ext}`;
  const fullPath = resolveSafeUploadPath(storageFilename);
  fs.writeFileSync(fullPath, buffer);

  return {
    storageFilename,
    normalizedMime,
    sizeBytes: buffer.length,
  };
}

export function readUploadFile(storageFilename: string): Buffer | null {
  try {
    const fullPath = resolveSafeUploadPath(storageFilename);
    if (!fs.existsSync(/* turbopackIgnore: true */ fullPath)) return null;
    return fs.readFileSync(/* turbopackIgnore: true */ fullPath);
  } catch {
    return null;
  }
}

export function deleteUploadFile(storageFilename: string): void {
  try {
    const fullPath = resolveSafeUploadPath(storageFilename);
    if (fs.existsSync(/* turbopackIgnore: true */ fullPath)) {
      fs.unlinkSync(/* turbopackIgnore: true */ fullPath);
    }
  } catch {
    // ignore cleanup error
  }
}
