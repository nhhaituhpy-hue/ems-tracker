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

export async function downloadPhoto(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !cdnDomains.some(domain => url.hostname.endsWith(`.${domain}`))) {
    throw new Error("Invalid Zalo photo URL");
  }
  const response = await fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(10_000), cache: "no-store", credentials: "omit",
  });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const mime = type === "image/jpg" ? "image/jpeg" : type;
  if (response.status !== 200 || !response.body || !mime || !/^image\/(jpeg|png|webp|gif)$/.test(mime) ||
      Number(response.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
    await response.body?.cancel();
    throw new Error("Invalid photo response");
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
      throw new Error("Oversized photo");
    }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks, size);
  if (!matchesMime(buffer, mime)) throw new Error("Invalid photo signature");
  return { buffer, mime };
}
