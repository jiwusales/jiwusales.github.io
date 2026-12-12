function crc32(bytes) {
 let crc = 0xffffffff;
 for (const byte of bytes) {
  crc ^= byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
 }
 return (crc ^ 0xffffffff) >>> 0;
}

export async function withPngResolution(blob, dpi = 300) {
 const pixelsPerMeter = Math.round(dpi / 0.0254);
 if (!Number.isFinite(dpi) || dpi <= 0 || pixelsPerMeter < 1 || pixelsPerMeter > 0xffffffff) {
  throw Error('PNG 解析度無效');
 }
 const bytes = new Uint8Array(await blob.arrayBuffer());
 const signature = [137, 80, 78, 71, 13, 10, 26, 10];
 if (bytes.length < 33 || !signature.every((byte, index) => bytes[index] === byte)) {
  throw Error('無法讀取成品 PNG');
 }
 const resolution = new Uint8Array(21);
 const resolutionView = new DataView(resolution.buffer);
 resolutionView.setUint32(0, 9);
 resolution.set([112, 72, 89, 115], 4); // pHYs
 resolutionView.setUint32(8, pixelsPerMeter);
 resolutionView.setUint32(12, pixelsPerMeter);
 resolution[16] = 1; // Pixels per meter.
 resolutionView.setUint32(17, crc32(resolution.subarray(4, 17)));

 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
 const parts = [bytes.subarray(0, 8)];
 let inserted = false;
 for (let offset = 8; offset + 12 <= bytes.length;) {
  const length = view.getUint32(offset);
  const end = offset + length + 12;
  if (end > bytes.length) throw Error('無法讀取成品 PNG');
  const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
  if (offset === 8 && (type !== 'IHDR' || length !== 13)) throw Error('無法讀取成品 PNG');
  if (type !== 'pHYs') parts.push(bytes.subarray(offset, end));
  if (type === 'IHDR' && !inserted) {
   parts.push(resolution);
   inserted = true;
  }
  if (type === 'IEND') return new Blob(parts, {type: 'image/png'});
  offset = end;
 }
 throw Error('無法讀取成品 PNG');
}
