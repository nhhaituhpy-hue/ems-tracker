import sharp from "sharp";
import { MAX_UPLOAD_BYTES } from "./storage";

const cdnDomains = ["zaloapp.com", "zalo.me", "zaloapp.vn", "zaloapp.net", "zdn.vn", "zaloapp.com.vn"];

function matchesMime(buffer: Buffer, mime: string) {
  switch (mime) {
    case "image/jpeg": return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    case "image/png": return buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    case "image/webp": return buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP";
    case "image/gif": return ["GIF87a", "GIF89a"].includes(buffer.toString("latin1", 0, 6));
    default: return false;
  }
}

// Only these fixed messages may be returned to the originating chat. Never include the URL.
export class PhotoError extends Error {}

export async function downloadPhoto(raw: string) {
  const url = URL.parse(raw);
  if (!url) throw new PhotoError("Liên kết ảnh không hợp lệ (IMG-URL).");
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !cdnDomains.some(domain => url.hostname.endsWith(`.${domain}`))) {
    throw new PhotoError("Nguồn ảnh chưa được hỗ trợ (IMG-HOST).");
  }
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(10_000), cache: "no-store", credentials: "omit",
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const declared = type === "image/jpg" ? "image/jpeg" : type;
  const binary = !declared || declared === "application/octet-stream" || declared === "binary/octet-stream";
  if (response.status !== 200 || !response.body || (!binary && !/^image\/(jpeg|png|webp|gif)$/.test(declared)) ||
      Number(response.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
    await response.body?.cancel();
    if (response.status !== 200) throw new PhotoError(`Không tải được ảnh từ Zalo (CDN-${response.status}).`);
    if (Number(response.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
      throw new PhotoError("Ảnh vượt 5 MB. Hãy tắt HD khi gửi lại (IMG-SIZE).");
    }
    throw new PhotoError("Zalo không trả về định dạng ảnh hỗ trợ (IMG-TYPE).");
  }

  // Bound decoded bytes even for compressed or chunked responses.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_UPLOAD_BYTES) {
      await reader.cancel();
      throw new PhotoError("Ảnh vượt 5 MB. Hãy tắt HD khi gửi lại (IMG-SIZE).");
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks, size);
  const mime = ["image/jpeg", "image/png", "image/webp", "image/gif"].find(m => matchesMime(buffer, m));
  if (!mime || (!binary && mime !== declared)) throw new PhotoError("Dữ liệu không khớp định dạng ảnh (IMG-DATA).");
  if (binary) {
    // Some Zalo CDN responses have only a generic type. Do not trust the filename.
    await sharp(buffer, { limitInputPixels: 40_000_000, failOn: "warning" })
      .resize({ width: 256, height: 256, fit: "inside" }).png().toBuffer()
      .catch(() => { throw new PhotoError("Ảnh tải về bị lỗi hoặc độ phân giải quá lớn (IMG-DECODE)."); });
  }
  return { buffer, mime };
}
