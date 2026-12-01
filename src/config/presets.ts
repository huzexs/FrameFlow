export type OutputFormat = 'jpeg' | 'png' | 'webp';
export type FitMode = 'cover' | 'contain';

export interface PublishingPreset {
  id: string;
  name: string;
  category: 'social' | 'ecommerce' | 'web' | 'custom';
  width: number;
  height: number;
  aspectRatioLabel: string;
  recommendedFormat: OutputFormat;
  recommendedQuality: number;
  defaultFitMode: FitMode;
  lastVerified: string;
  note: string;
}

export const PUBLISHING_PRESETS: PublishingPreset[] = [
  {
    id: 'square-1080',
    name: 'Square Feed',
    category: 'social',
    width: 1080,
    height: 1080,
    aspectRatioLabel: '1:1',
    recommendedFormat: 'jpeg',
    recommendedQuality: 86,
    defaultFitMode: 'cover',
    lastVerified: '2026-11-01',
    note: 'Commonly used square feed dimension; not an official platform specification.',
  },
  {
    id: 'portrait-4-5',
    name: 'Portrait Feed',
    category: 'social',
    width: 1080,
    height: 1350,
    aspectRatioLabel: '4:5',
    recommendedFormat: 'jpeg',
    recommendedQuality: 86,
    defaultFitMode: 'cover',
    lastVerified: '2026-11-01',
    note: 'Tall feed format designed for vertical mobile screens.',
  },
  {
    id: 'story-reel-9-16',
    name: 'Story & Reel',
    category: 'social',
    width: 1080,
    height: 1920,
    aspectRatioLabel: '9:16',
    recommendedFormat: 'jpeg',
    recommendedQuality: 85,
    defaultFitMode: 'contain',
    lastVerified: '2026-11-01',
    note: 'Full-screen vertical canvas; Fit mode preserves full subject with framing.',
  },
  {
    id: 'landscape-16-9',
    name: 'Widescreen Landscape',
    category: 'social',
    width: 1920,
    height: 1080,
    aspectRatioLabel: '16:9',
    recommendedFormat: 'webp',
    recommendedQuality: 85,
    defaultFitMode: 'cover',
    lastVerified: '2026-11-01',
    note: 'High-definition 16:9 frame for video thumbnails, decks, and wide headers.',
  },
  {
    id: 'ecommerce-catalog-2000',
    name: 'Store Catalog Square',
    category: 'ecommerce',
    width: 2000,
    height: 2000,
    aspectRatioLabel: '1:1',
    recommendedFormat: 'webp',
    recommendedQuality: 88,
    defaultFitMode: 'contain',
    lastVerified: '2026-11-01',
    note: 'High-resolution square product canvas suited for storefront zoom.',
  },
  {
    id: 'web-og-card',
    name: 'Link Share Card',
    category: 'web',
    width: 1200,
    height: 630,
    aspectRatioLabel: '1.91:1',
    recommendedFormat: 'jpeg',
    recommendedQuality: 84,
    defaultFitMode: 'cover',
    lastVerified: '2026-11-01',
    note: 'Standard link preview dimensions for OpenGraph metadata.',
  },
  {
    id: 'custom',
    name: 'Custom Dimensions',
    category: 'custom',
    width: 1200,
    height: 1200,
    aspectRatioLabel: 'Custom',
    recommendedFormat: 'webp',
    recommendedQuality: 85,
    defaultFitMode: 'contain',
    lastVerified: '2026-11-01',
    note: 'Specify exact output width and height in pixels.',
  },
];

export function getPresetById(id: string): PublishingPreset {
  return PUBLISHING_PRESETS.find((preset) => preset.id === id) ?? PUBLISHING_PRESETS[0];
}
