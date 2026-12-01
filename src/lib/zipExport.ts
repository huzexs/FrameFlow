import JSZip from 'jszip';

export interface ZipExportEntry {
  outputFilename: string;
  blob: Blob;
  originalFilename: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  originalBytes: number;
  outputBytes: number;
}

export async function buildBatchZipArchive(
  batchTitle: string,
  entries: ZipExportEntry[],
  onProgress?: (percent: number) => void
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const safeFolder =
    batchTitle
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || 'frameflow-export';

  const imagesFolder = zip.folder(`${safeFolder}/images`);
  if (!imagesFolder) {
    throw new Error('Unable to create ZIP archive folder.');
  }

  for (const entry of entries) {
    imagesFolder.file(entry.outputFilename, entry.blob);
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    batchTitle,
    fileCount: entries.length,
    files: entries.map((e) => ({
      originalFilename: e.originalFilename,
      outputFilename: e.outputFilename,
      originalDimensions: `${e.originalWidth}x${e.originalHeight}`,
      outputDimensions: `${e.outputWidth}x${e.outputHeight}`,
      originalBytes: e.originalBytes,
      outputBytes: e.outputBytes,
    })),
  };

  zip.file(`${safeFolder}/manifest.json`, JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      onProgress?.(Math.round(metadata.percent));
    }
  );

  return {
    blob,
    filename: `${safeFolder}.zip`,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
