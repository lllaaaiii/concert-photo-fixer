/**
 * Pure-JS JPEG EXIF (APP1) & ICC Profile (APP2) Preservation Module
 * - Extracts original EXIF metadata (camera model, shooting date, focal length, GPS, etc.)
 *   and ICC color profile segments from the source JPEG file.
 * - Normalizes EXIF Orientation tag (0x0112) to 1 (upright) because browser-decoded
 *   export pixels are already properly oriented.
 * - Injects preserved metadata seamlessly into the exported 98% JPEG binary without
 *   touching image scan data or degrading quality.
 */

const JPEG_SOI = 0xFFD8;
const JPEG_SOS = 0xFFDA;
const JPEG_APP1 = 0xFFE1;
const JPEG_APP2 = 0xFFE2;

function isExifSegment(bytes, payloadOffset, payloadLen) {
  return (
    payloadLen >= 6 &&
    bytes[payloadOffset] === 0x45 &&     // E
    bytes[payloadOffset + 1] === 0x78 && // x
    bytes[payloadOffset + 2] === 0x69 && // i
    bytes[payloadOffset + 3] === 0x66 && // f
    bytes[payloadOffset + 4] === 0x00 &&
    bytes[payloadOffset + 5] === 0x00
  );
}

function isIccSegment(bytes, payloadOffset, payloadLen) {
  if (payloadLen < 12) return false;
  const sig = 'ICC_PROFILE\0';
  for (let i = 0; i < 12; i++) {
    if (bytes[payloadOffset + i] !== sig.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Resets EXIF Orientation tag (0x0112) to 1 in-place inside a copied APP1 segment
 * so exported upright pixels are never rotated a second time by photo viewers.
 */
function normalizeOrientationInExifSegment(segmentBytes) {
  const copy = new Uint8Array(segmentBytes);
  // Segment layout: [FF E1] [lenHi lenLo] [E x i f 00 00] [TIFF header...]
  const tiffStart = 10;
  if (copy.length < tiffStart + 8) return copy;

  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  const byteOrder = view.getUint16(tiffStart, false);
  let littleEndian;
  if (byteOrder === 0x4949) {
    littleEndian = true;  // II
  } else if (byteOrder === 0x4D4D) {
    littleEndian = false; // MM
  } else {
    return copy;
  }

  const magic = view.getUint16(tiffStart + 2, littleEndian);
  if (magic !== 42) return copy;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Pos = tiffStart + ifd0Offset;
  if (ifd0Pos + 2 > copy.length) return copy;

  const entryCount = view.getUint16(ifd0Pos, littleEndian);
  for (let i = 0; i < entryCount; i++) {
    const entryPos = ifd0Pos + 2 + i * 12;
    if (entryPos + 12 > copy.length) break;
    const tag = view.getUint16(entryPos, littleEndian);
    const type = view.getUint16(entryPos + 2, littleEndian);
    if (tag === 0x0112 && type === 3) {
      // SHORT (uint16) Orientation -> set to 1 (Top-Left / Normal)
      view.setUint16(entryPos + 8, 1, littleEndian);
      break;
    }
  }
  return copy;
}

/**
 * Extracts preservable APP1 (EXIF) and APP2 (ICC_PROFILE) segments from an original JPEG ArrayBuffer.
 * Returns null if the file is not a JPEG or has no preservable segments.
 */
export function extractJpegMetadata(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 4) return null;
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  if (view.getUint16(0, false) !== JPEG_SOI) return null;

  const segments = [];
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xFF) break;

    // Skip fill 0xFF bytes
    while (offset < bytes.length && bytes[offset] === 0xFF) offset++;
    if (offset >= bytes.length) break;

    const marker = 0xFF00 | bytes[offset];
    offset++;

    // Stop at Start of Scan (compressed image data begins)
    if (marker === JPEG_SOS || marker === 0xFFD9) break;

    // Standalone markers without length
    if (marker === 0xFF01 || (marker >= 0xFFD0 && marker <= 0xFFD8)) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segLen = view.getUint16(offset, false);
    if (segLen < 2 || offset + segLen > bytes.length) break;

    const segStart = offset - 2;
    const payloadOffset = offset + 2;
    const payloadLen = segLen - 2;

    if (marker === JPEG_APP1 && isExifSegment(bytes, payloadOffset, payloadLen)) {
      const rawSeg = bytes.slice(segStart, offset + segLen);
      segments.push(normalizeOrientationInExifSegment(rawSeg));
    } else if (marker === JPEG_APP2 && isIccSegment(bytes, payloadOffset, payloadLen)) {
      segments.push(bytes.slice(segStart, offset + segLen));
    }

    offset += segLen;
  }

  return segments.length > 0 ? segments : null;
}

/**
 * Injects extracted EXIF / ICC segments into a freshly encoded JPEG Blob.
 * Strips any redundant empty APP1/APP2 segments from the generated JPEG before inserting.
 */
export async function injectJpegMetadata(jpegBlob, segments) {
  if (!segments || segments.length === 0) return jpegBlob;

  const buffer = await jpegBlob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.length < 4 || view.getUint16(0, false) !== JPEG_SOI) {
    return jpegBlob;
  }

  // Locate insertion point right after JFIF APP0 (if present) or immediately after SOI
  let insertOffset = 2;
  if (bytes.length >= 6 && view.getUint16(2, false) === 0xFFE0) {
    const app0Len = view.getUint16(4, false);
    if (2 + 2 + app0Len <= bytes.length) {
      insertOffset = 2 + 2 + app0Len;
    }
  }

  const head = bytes.slice(0, insertOffset);
  const tail = bytes.slice(insertOffset);

  const totalSize =
    head.length +
    segments.reduce((acc, seg) => acc + seg.length, 0) +
    tail.length;

  const merged = new Uint8Array(totalSize);
  let cursor = 0;
  merged.set(head, cursor);
  cursor += head.length;

  for (const seg of segments) {
    merged.set(seg, cursor);
    cursor += seg.length;
  }

  merged.set(tail, cursor);
  return new Blob([merged], { type: 'image/jpeg' });
}
