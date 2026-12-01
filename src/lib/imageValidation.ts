import type { FitMode, OutputFormat } from '../config/presets';

export type SupportedInputMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface MagicByteValidationResult {
  valid: boolean;
  detectedMime: SupportedInputMime | null;
  reason?: string;
}

/**
 * Validates actual binary file headers (magic bytes) rather than trusting file extensions or browser MIME strings.
 */
export function detectImageFormatFromBytes(bytes: Uint8Array): MagicByteValidationResult {
  if (bytes.length < 12) {
    return {
      valid: false,
      detectedMime: null,
      reason: 'File is too small or corrupted to be a valid image.',
    };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, detectedMime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { valid: true, detectedMime: 'image/png' };
  }

  // WebP: "RIFF" (52 49 46 46) .... "WEBP" (57 45 42 50)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { valid: true, detectedMime: 'image/webp' };
  }

  return {
    valid: false,
    detectedMime: null,
    reason: 'Unsupported or invalid image signature. Only JPEG, PNG, and WebP files are accepted.',
  };
}

export interface TransformGeometryInput {
  sourceWidth: number;
  sourceHeight: number;
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  paddingPx: number;
}

export interface TransformGeometryOutput {
  canvasWidth: number;
  canvasHeight: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/**
 * Computes exact source/destination draw rectangles without distorting aspect ratio.
 */
export function computeTransformGeometry(input: TransformGeometryInput): TransformGeometryOutput {
  const sourceWidth = Math.max(1, Math.round(input.sourceWidth));
  const sourceHeight = Math.max(1, Math.round(input.sourceHeight));
  const targetWidth = Math.max(16, Math.round(input.targetWidth));
  const targetHeight = Math.max(16, Math.round(input.targetHeight));
  const maxSafePadding = Math.floor(Math.min(targetWidth, targetHeight) * 0.4);
  const padding = Math.max(0, Math.min(Math.round(input.paddingPx), maxSafePadding));

  const innerW = Math.max(1, targetWidth - padding * 2);
  const innerH = Math.max(1, targetHeight - padding * 2);
  const sourceRatio = sourceWidth / sourceHeight;
  const innerRatio = innerW / innerH;

  if (input.fitMode === 'cover') {
    let sx = 0;
    let sy = 0;
    let sw = sourceWidth;
    let sh = sourceHeight;

    if (sourceRatio > innerRatio) {
      // Source is wider: crop left/right
      sw = Math.round(sourceHeight * innerRatio);
      sx = Math.round((sourceWidth - sw) / 2);
    } else if (sourceRatio < innerRatio) {
      // Source is taller: crop top/bottom
      sh = Math.round(sourceWidth / innerRatio);
      sy = Math.round((sourceHeight - sh) / 2);
    }

    return {
      canvasWidth: targetWidth,
      canvasHeight: targetHeight,
      sx,
      sy,
      sw,
      sh,
      dx: padding,
      dy: padding,
      dw: innerW,
      dh: innerH,
    };
  }

  // Fit mode ('contain'): preserve full subject inside inner box with centered alignment
  let dw = innerW;
  let dh = innerH;
  if (sourceRatio > innerRatio) {
    dh = Math.max(1, Math.round(innerW / sourceRatio));
  } else {
    dw = Math.max(1, Math.round(innerH * sourceRatio));
  }

  const dx = padding + Math.round((innerW - dw) / 2);
  const dy = padding + Math.round((innerH - dh) / 2);

  return {
    canvasWidth: targetWidth,
    canvasHeight: targetHeight,
    sx: 0,
    sy: 0,
    sw: sourceWidth,
    sh: sourceHeight,
    dx,
    dy,
    dw,
    dh,
  };
}

export function calculateCompressionSavings(originalBytes: number, outputBytes: number): {
  deltaBytes: number;
  savingsPercent: number;
  increased: boolean;
} {
  if (originalBytes <= 0) {
    return { deltaBytes: 0, savingsPercent: 0, increased: false };
  }
  const deltaBytes = originalBytes - outputBytes;
  const savingsPercent = Math.round((deltaBytes / originalBytes) * 1000) / 10;
  return {
    deltaBytes,
    savingsPercent,
    increased: outputBytes > originalBytes,
  };
}

export function getExtensionForFormat(format: OutputFormat): string {
  switch (format) {
    case 'jpeg':
      return 'jpg';
    case 'png':
      return 'png';
    case 'webp':
      return 'webp';
  }
}

export function getMimeForFormat(format: OutputFormat): SupportedInputMime {
  switch (format) {
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
  }
}

export function sanitizeBaseFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const clean = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return clean || 'image';
}

export function buildOutputFilename(
  originalFilename: string,
  width: number,
  height: number,
  format: OutputFormat,
  index?: number
): string {
  const base = sanitizeBaseFilename(originalFilename);
  const ext = getExtensionForFormat(format);
  const suffix = typeof index === 'number' ? `-${String(index + 1).padStart(2, '0')}` : '';
  return `${base}-${width}x${height}${suffix}.${ext}`;
}

export function validateBatchCandidate(params: {
  fileSize: number;
  maxFileSizeBytes: number;
  currentCount: number;
  maxBatchSize: number;
}): { ok: boolean; error?: string } {
  if (params.currentCount >= params.maxBatchSize) {
    return {
      ok: false,
      error: `Batch limit reached (${params.maxBatchSize} files max on current plan).`,
    };
  }
  if (params.fileSize <= 0) {
    return { ok: false, error: 'File is empty.' };
  }
  if (params.fileSize > params.maxFileSizeBytes) {
    const mb = Math.round(params.maxFileSizeBytes / (1024 * 1024));
    return {
      ok: false,
      error: `File exceeds the ${mb} MB size limit for your current plan.`,
    };
  }
  return { ok: true };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}
