// Base64 for font and image bytes, in chunks small enough for fromCharCode.
export function toBase64(bytes) {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}
export const fromBase64 = (text) => Uint8Array.from(atob(String(text).replace(/\s/g, '')), (c) => c.charCodeAt(0));
