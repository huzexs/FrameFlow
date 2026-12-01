import {
  computeTransformGeometry,
  getMimeForFormat,
} from '../lib/imageValidation';
import type { FitMode, OutputFormat } from '../config/presets';

export interface WorkerProcessMessage {
  jobId: string;
  buffer: ArrayBuffer;
  sourceMime: string;
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  format: OutputFormat;
  quality: number;
  paddingPx: number;
  backgroundColor: string;
}

export interface WorkerProcessResponse {
  jobId: string;
  ok: boolean;
  outputBuffer?: ArrayBuffer;
  outputWidth?: number;
  outputHeight?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  outputMime?: string;
  error?: string;
}

self.onmessage = async (event: MessageEvent<WorkerProcessMessage>) => {
  const msg = event.data;
  try {
    const inputBlob = new Blob([msg.buffer], { type: msg.sourceMime });
    const bitmap = await createImageBitmap(inputBlob);

    const geometry = computeTransformGeometry({
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      targetWidth: msg.targetWidth,
      targetHeight: msg.targetHeight,
      fitMode: msg.fitMode,
      paddingPx: msg.paddingPx,
    });

    const canvas = new OffscreenCanvas(geometry.canvasWidth, geometry.canvasHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      throw new Error('2D rendering context unavailable in worker.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const shouldFillBackground =
      msg.format === 'jpeg' ||
      msg.fitMode === 'contain' ||
      msg.paddingPx > 0 ||
      msg.backgroundColor !== 'transparent';

    if (shouldFillBackground) {
      const fill =
        msg.backgroundColor === 'transparent' && msg.format === 'jpeg'
          ? '#ffffff'
          : msg.backgroundColor;
      if (fill !== 'transparent') {
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, geometry.canvasWidth, geometry.canvasHeight);
      }
    }

    ctx.drawImage(
      bitmap,
      geometry.sx,
      geometry.sy,
      geometry.sw,
      geometry.sh,
      geometry.dx,
      geometry.dy,
      geometry.dw,
      geometry.dh
    );

    const sourceWidth = bitmap.width;
    const sourceHeight = bitmap.height;
    bitmap.close();

    const outputMime = getMimeForFormat(msg.format);
    const qualityNormalized = Math.max(0.1, Math.min(1, msg.quality / 100));
    const outputBlob = await canvas.convertToBlob({
      type: outputMime,
      quality: msg.format === 'png' ? undefined : qualityNormalized,
    });

    const outputBuffer = await outputBlob.arrayBuffer();
    const response: WorkerProcessResponse = {
      jobId: msg.jobId,
      ok: true,
      outputBuffer,
      outputWidth: geometry.canvasWidth,
      outputHeight: geometry.canvasHeight,
      sourceWidth,
      sourceHeight,
      outputMime,
    };

    (self as unknown as Worker).postMessage(response, [outputBuffer]);
  } catch (error) {
    const response: WorkerProcessResponse = {
      jobId: msg.jobId,
      ok: false,
      error: error instanceof Error ? error.message : 'Image transformation failed.',
    };
    (self as unknown as Worker).postMessage(response);
  }
};
