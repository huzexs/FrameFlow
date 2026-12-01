import { BRAND_CONFIG } from '../config/brand';

export const EN_COPY = {
  nav: {
    features: 'Features',
    pricing: 'Pricing',
    workspace: 'Workspace',
    help: 'Help',
    signIn: 'Sign In',
    dashboard: 'Dashboard',
    history: 'History',
    billing: 'Billing',
    settings: 'Settings',
  },
  hero: {
    title: 'Prepare entire image batches for every channel in seconds.',
    subtitle: `${BRAND_CONFIG.name} resizes, crops, pads, compresses, and converts JPEG, PNG, and WebP files directly in your browser without distorting proportions or overwriting originals.`,
    primaryCta: 'Open Batch Workspace',
    secondaryCta: 'View Pricing',
  },
  workspace: {
    title: 'Batch Image Workspace',
    dropHeading: 'Drop JPEG, PNG, or WebP files here',
    dropSubheading: 'Validated by binary file header before processing. Originals remain untouched.',
    loadSamples: 'Load Studio Sample Pack',
    processBatch: 'Process Batch',
    downloadZip: 'Download All (.zip)',
    clearQueue: 'Clear Queue',
  },
} as const;
