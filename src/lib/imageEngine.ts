import type { FitMode, OutputFormat } from '../config/presets';
import {
  buildOutputFilename,
  computeTransformGeometry,
  detectImageFormatFromBytes,
  getMimeForFormat,
  type SupportedInputMime,
} from './imageValidation';
import type {
  WorkerProcessMessage,
  WorkerProcessResponse,
} from '../workers/imageProcessor.worker';

export interface ProcessImageOptions {
  targetWidth: number;
  targetHeight: number;
  fitMode: FitMode;
  format: OutputFormat;
  quality: number;
  paddingPx: number;
  backgroundColor: string;
}

export interface ProcessedImageResult {
  outputBlob: Blob;
  outputUrl: string;
  outputFilename: string;
  outputMime: SupportedInputMime;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  originalBytes: number;
  outputBytes: number;
}

export async function inspectImageFile(file: File): Promise<{
  detectedMime: SupportedInputMime;
  width: number;
  height: number;
  previewUrl: string;
}> {
  const headerSlice = await file.slice(0, 32).arrayBuffer();
  const magic = detectImageFormatFromBytes(new Uint8Array(headerSlice));
  if (!magic.valid || !magic.detectedMime) {
    throw new Error(magic.reason ?? 'Unsupported or corrupted image file.');
  }

  const previewUrl = URL.createObjectURL(file);
  try {
    const dimensions = await readImageDimensions(previewUrl);
    return {
      detectedMime: magic.detectedMime,
      width: dimensions.width,
      height: dimensions.height,
      previewUrl,
    };
  } catch {
    URL.revokeObjectURL(previewUrl);
    throw new Error('Could not decode image dimensions. File may be corrupted.');
  }
}

function readImageDimensions(objectUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('Invalid image dimensions.'));
      } else {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      }
    };
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = objectUrl;
  });
}

function canUseWorkerOffscreen(): boolean {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

export class ImageProcessingPool {
  private worker: Worker | null = null;
  private pending = new Map<
    string,
    { resolve: (value: WorkerProcessResponse) => void; reject: (reason: Error) => void }
  >();

  private ensureWorker(): Worker | null {
    if (!canUseWorkerOffscreen()) return null;
    if (!this.worker) {
      this.worker = new Worker(
        new URL('../workers/imageProcessor.worker.ts', import.meta.url),
        { type: 'module' }
      );
      this.worker.onmessage = (event: MessageEvent<WorkerProcessResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.jobId);
        if (entry) {
          this.pending.delete(res.jobId);
          entry.resolve(res);
        }
      };
      this.worker.onerror = (err) => {
        for (const [, entry] of this.pending) {
          entry.reject(new Error(err.message || 'Worker processing error.'));
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  async processFile(
    file: File,
    sourceMime: SupportedInputMime,
    options: ProcessImageOptions,
    index: number
  ): Promise<ProcessedImageResult> {
    const worker = this.ensureWorker();
    if (worker) {
      const buffer = await file.arrayBuffer();
      const jobId = crypto.randomUUID();
      const response = await new Promise<WorkerProcessResponse>((resolve, reject) => {
        this.pending.set(jobId, { resolve, reject });
        const payload: WorkerProcessMessage = {
          jobId,
          buffer,
          sourceMime,
          targetWidth: options.targetWidth,
          targetHeight: options.targetHeight,
          fitMode: options.fitMode,
          format: options.format,
          quality: options.quality,
          paddingPx: options.paddingPx,
          backgroundColor: options.backgroundColor,
        };
        worker.postMessage(payload, [buffer]);
      });

      if (response.ok && response.outputBuffer && response.outputMime) {
        const outputBlob = new Blob([response.outputBuffer], { type: response.outputMime });
        const outputUrl = URL.createObjectURL(outputBlob);
        return {
          outputBlob,
          outputUrl,
          outputFilename: buildOutputFilename(
            file.name,
            response.outputWidth ?? options.targetWidth,
            response.outputHeight ?? options.targetHeight,
            options.format,
            index
          ),
          outputMime: response.outputMime as SupportedInputMime,
          originalWidth: response.sourceWidth ?? 0,
          originalHeight: response.sourceHeight ?? 0,
          outputWidth: response.outputWidth ?? options.targetWidth,
          outputHeight: response.outputHeight ?? options.targetHeight,
          originalBytes: file.size,
          outputBytes: outputBlob.size,
        };
      }
      // If OffscreenCanvas in worker failed (e.g. unsupported format), fall through to DOM canvas fallback
    }

    return processOnMainThreadCanvas(file, options, index);
  }

  terminate() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.clear();
  }
}

async function processOnMainThreadCanvas(
  file: File,
  options: ProcessImageOptions,
  index: number
): Promise<ProcessedImageResult> {
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image in canvas fallback.'));
      el.src = srcUrl;
    });

    const geometry = computeTransformGeometry({
      sourceWidth: img.naturalWidth,
      sourceHeight: img.naturalHeight,
      targetWidth: options.targetWidth,
      targetHeight: options.targetHeight,
      fitMode: options.fitMode,
      paddingPx: options.paddingPx,
    });

    const canvas = document.createElement('canvas');
    canvas.width = geometry.canvasWidth;
    canvas.height = geometry.canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const shouldFillBackground =
      options.format === 'jpeg' ||
      options.fitMode === 'contain' ||
      options.paddingPx > 0 ||
      options.backgroundColor !== 'transparent';

    if (shouldFillBackground) {
      const fill =
        options.backgroundColor === 'transparent' && options.format === 'jpeg'
          ? '#ffffff'
          : options.backgroundColor;
      if (fill !== 'transparent') {
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, geometry.canvasWidth, geometry.canvasHeight);
      }
    }

    ctx.drawImage(
      img,
      geometry.sx,
      geometry.sy,
      geometry.sw,
      geometry.sh,
      geometry.dx,
      geometry.dy,
      geometry.dw,
      geometry.dh
    );

    const outputMime = getMimeForFormat(options.format);
    const qualityNormalized = Math.max(0.1, Math.min(1, options.quality / 100));
    const outputBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error('Failed to encode output image.'));
          else resolve(blob);
        },
        outputMime,
        options.format === 'png' ? undefined : qualityNormalized
      );
    });

    const outputUrl = URL.createObjectURL(outputBlob);
    return {
      outputBlob,
      outputUrl,
      outputFilename: buildOutputFilename(
        file.name,
        geometry.canvasWidth,
        geometry.canvasHeight,
        options.format,
        index
      ),
      outputMime,
      originalWidth: img.naturalWidth,
      originalHeight: img.naturalHeight,
      outputWidth: geometry.canvasWidth,
      outputHeight: geometry.canvasHeight,
      originalBytes: file.size,
      outputBytes: outputBlob.size,
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}
