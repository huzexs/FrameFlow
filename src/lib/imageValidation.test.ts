import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutputFilename,
  calculateCompressionSavings,
  computeTransformGeometry,
  detectImageFormatFromBytes,
  validateBatchCandidate,
} from './imageValidation';

test('detectImageFormatFromBytes validates actual magic bytes and rejects spoofed extensions', () => {
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(detectImageFormatFromBytes(jpegBytes), {
    valid: true,
    detectedMime: 'image/jpeg',
  });

  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.deepEqual(detectImageFormatFromBytes(pngBytes), {
    valid: true,
    detectedMime: 'image/png',
  });

  const webpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  assert.deepEqual(detectImageFormatFromBytes(webpBytes), {
    valid: true,
    detectedMime: 'image/webp',
  });

  const htmlSpoof = new TextEncoder().encode('<html>not an image</html>');
  const invalid = detectImageFormatFromBytes(htmlSpoof);
  assert.equal(invalid.valid, false);
  assert.equal(invalid.detectedMime, null);

  const truncated = new Uint8Array([0xff, 0xd8, 0xff]);
  assert.equal(detectImageFormatFromBytes(truncated).valid, false);
});

test('computeTransformGeometry preserves aspect ratio in both cover and contain modes', () => {
  // Wide 2000x1000 photo into 1080x1080 square cover -> crops width symmetrically to 1000x1000
  const cover = computeTransformGeometry({
    sourceWidth: 2000,
    sourceHeight: 1000,
    targetWidth: 1080,
    targetHeight: 1080,
    fitMode: 'cover',
    paddingPx: 0,
  });
  assert.equal(cover.sw, 1000);
  assert.equal(cover.sh, 1000);
  assert.equal(cover.sx, 500);
  assert.equal(cover.sy, 0);
  assert.equal(cover.dw, 1080);
  assert.equal(cover.dh, 1080);

  // Wide 2000x1000 photo into 1000x1000 contain with 50px padding -> inner 900x900 -> 900x450 centered
  const contain = computeTransformGeometry({
    sourceWidth: 2000,
    sourceHeight: 1000,
    targetWidth: 1000,
    targetHeight: 1000,
    fitMode: 'contain',
    paddingPx: 50,
  });
  assert.equal(contain.dw, 900);
  assert.equal(contain.dh, 450);
  assert.equal(contain.dx, 50);
  assert.equal(contain.dy, 275);
});

test('calculateCompressionSavings handles savings and size increases accurately', () => {
  const saved = calculateCompressionSavings(1000, 450);
  assert.equal(saved.deltaBytes, 550);
  assert.equal(saved.savingsPercent, 55);
  assert.equal(saved.increased, false);

  const larger = calculateCompressionSavings(500, 750);
  assert.equal(larger.deltaBytes, -250);
  assert.equal(larger.savingsPercent, -50);
  assert.equal(larger.increased, true);
});

test('buildOutputFilename sanitizes unsafe characters and appends dimensions', () => {
  const filename = buildOutputFilename('My Product Shot (Final)!.JPG', 1080, 1350, 'webp', 0);
  assert.equal(filename, 'my-product-shot-final-1080x1350-01.webp');
});

test('validateBatchCandidate enforces batch size and file size caps', () => {
  assert.equal(
    validateBatchCandidate({
      fileSize: 1024,
      maxFileSizeBytes: 5000,
      currentCount: 0,
      maxBatchSize: 10,
    }).ok,
    true
  );

  assert.equal(
    validateBatchCandidate({
      fileSize: 6000,
      maxFileSizeBytes: 5000,
      currentCount: 0,
      maxBatchSize: 10,
    }).ok,
    false
  );

  assert.equal(
    validateBatchCandidate({
      fileSize: 1024,
      maxFileSizeBytes: 5000,
      currentCount: 10,
      maxBatchSize: 10,
    }).ok,
    false
  );
});
