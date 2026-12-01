import React, { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { PRICING_CONFIG, formatMinorCurrency } from '../config/plans';
import { PUBLISHING_PRESETS } from '../config/presets';
import { EN_COPY } from '../i18n/en';
import { useApp } from '../context/AppContext';

const HERO_IMAGE = '/src/assets/images/hero_studio_showcase_1796137905015.jpg';

const SAMPLE_CARDS = [
  {
    src: '/src/assets/images/sample_product_watch_1796137905786.jpg',
    title: 'Chronograph Product Shot',
    presetId: 'ecommerce-catalog-2000',
    sourceMeta: '1400 × 1050 · 4:3 · JPEG',
    outputMeta: '2000 × 2000 · 1:1 · WebP',
    aspectClass: 'aspect-[4/3]',
  },
  {
    src: '/src/assets/images/sample_editorial_portrait_1796137906889.jpg',
    title: 'Editorial Portrait',
    presetId: 'portrait-4-5',
    sourceMeta: '1200 × 1600 · 3:4 · JPEG',
    outputMeta: '1080 × 1350 · 4:5 · JPEG',
    aspectClass: 'aspect-[3/4]',
  },
  {
    src: '/src/assets/images/sample_botanical_ceramics_1796137907384.jpg',
    title: 'Ceramics Still Life',
    presetId: 'square-1080',
    sourceMeta: '1200 × 1200 · 1:1 · JPEG',
    outputMeta: '1080 × 1080 · 1:1 · WebP',
    aspectClass: 'aspect-square',
  },
];

export function LandingPage() {
  const { navigate, setPresetJumpId } = useApp();
  const [heroLoaded, setHeroLoaded] = useState(true);
  const [activePresetPreview, setActivePresetPreview] = useState(PUBLISHING_PRESETS[0].id);

  const selectedPreset =
    PUBLISHING_PRESETS.find((p) => p.id === activePresetPreview) ?? PUBLISHING_PRESETS[0];

  return (
    <div>
      {/* Section 1: Hero Proposition */}
      <section className="mx-auto max-w-[1200px] px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-xs font-medium tracking-wide text-accent">
              Batch Image Preparation · Browser-Speed Processing
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight leading-[1.08] text-ink text-balance">
              {EN_COPY.hero.title}
            </h1>
            <p className="text-base sm:text-lg text-ink-secondary leading-relaxed max-w-[54ch]">
              {EN_COPY.hero.subtitle}
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => navigate('/workspace')}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-accent text-accent-fg font-semibold text-sm hover:bg-accent-hover transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>{EN_COPY.hero.primaryCta}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/pricing');
                }}
                className="inline-flex items-center min-h-11 sm:min-h-0 px-4 py-3 text-sm font-medium text-ink-secondary hover:text-ink underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                {EN_COPY.hero.secondaryCta}
              </a>
            </div>

            <div className="pt-4 border-t border-hairline flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
              <span>JPEG · PNG · WebP</span>
              <span aria-hidden="true">·</span>
              <span>Off-thread Web Workers</span>
              <span aria-hidden="true">·</span>
              <span>EXIF location stripped by default</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[280px] rounded-2xl overflow-hidden border border-hairline bg-surface">
              {heroLoaded ? (
                <img
                  src={HERO_IMAGE}
                  alt="Commercial studio setup showcasing precision framing and optical glass"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroLoaded(false)}
                  className="w-full h-full object-cover aspect-video lg:aspect-auto"
                />
              ) : (
                <div className="w-full h-full min-h-[320px] flex items-center justify-center bg-elevated p-8 text-center">
                  <p className="font-display text-lg font-semibold text-ink">
                    Precision Studio Batch Workflow
                  </p>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-6">
                <p className="font-mono-tabular text-xs text-white/80">
                  Target: 1080 × 1080 · Fit: Crop · Format: WebP (85%)
                </p>
                <p className="text-sm font-medium text-white mt-1">
                  Zero distortion across portrait, square, and storefront ratios.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Mechanism / Core Workflow (Editorial Numbered Capabilities) */}
      <section className="border-t border-hairline bg-surface">
        <div className="mx-auto max-w-[1200px] px-6 py-20">
          <div className="max-w-2xl mb-12 space-y-3">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink text-balance">
              One focused workflow from raw upload to verified export.
            </h2>
            <p className="text-base text-ink-secondary">
              Built for creators, store owners, and social teams who prepare dozens of images each week.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="space-y-3 pt-4 border-t border-hairline">
              <p className="font-mono-tabular text-xs text-accent font-semibold">01</p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Binary Header Validation
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Every dropped file is inspected by magic bytes before entering the queue, catching renamed or corrupted files immediately.
              </p>
            </div>

            <div className="space-y-3 pt-4 border-t border-hairline">
              <p className="font-mono-tabular text-xs text-accent font-semibold">02</p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Proportion-Safe Geometry
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Switch cleanly between Cover cropping and Fit padding with custom canvas colors—never stretched or squashed.
              </p>
            </div>

            <div className="space-y-3 pt-4 border-t border-hairline">
              <p className="font-mono-tabular text-xs text-accent font-semibold">03</p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Non-Blocking Web Workers
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Resizing, compression, and metadata removal run off the main UI thread so large batches stay responsive on everyday laptops.
              </p>
            </div>

            <div className="space-y-3 pt-4 border-t border-hairline">
              <p className="font-mono-tabular text-xs text-accent font-semibold">04</p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Verified Savings & ZIP Export
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Inspect before-and-after previews with real file-size deltas, then download single files or an organized ZIP archive with manifest.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Interactive Preset & Studio Sample Showcase */}
      <section className="border-t border-hairline">
        <div className="mx-auto max-w-[1200px] px-6 py-20 space-y-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-xl">
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink text-balance">
                Centralized publishing presets with transparent geometry.
              </h2>
              <p className="text-base text-ink-secondary">
                Choose a practical publishing preset or enter custom pixel dimensions. Every preset records its aspect ratio and last verification date.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-surface border border-hairline">
              {PUBLISHING_PRESETS.slice(0, 5).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setActivePresetPreview(preset.id)}
                  className={`min-h-11 sm:min-h-0 px-3 py-2.5 sm:py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activePresetPreview === preset.id
                      ? 'bg-accent text-accent-fg'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-hairline bg-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-display text-lg font-semibold text-ink">
                {selectedPreset.name}
              </p>
              <p className="text-sm text-ink-secondary">{selectedPreset.note}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0">
              <div className="text-left sm:text-right">
                <p className="font-mono-tabular text-sm font-semibold text-ink">
                  {selectedPreset.width} × {selectedPreset.height} px
                </p>
                <p className="text-xs text-ink-muted font-mono-tabular">
                  {selectedPreset.aspectRatioLabel} · {selectedPreset.recommendedFormat.toUpperCase()} · Verified {selectedPreset.lastVerified}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPresetJumpId(selectedPreset.id);
                  navigate('/workspace');
                }}
                className="min-h-11 sm:min-h-0 px-4 py-2.5 sm:py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-ink hover:border-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Use This Preset
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {SAMPLE_CARDS.map((card) => (
              <article
                key={card.title}
                className="rounded-xl border border-hairline bg-surface overflow-hidden flex flex-col"
              >
                <div className="h-64 bg-elevated overflow-hidden">
                  <img
                    src={card.src}
                    alt={card.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-ink">{card.title}</h3>
                    <p className="font-mono-tabular text-xs text-ink-muted mt-1">
                      Input: {card.sourceMeta}
                    </p>
                    <p className="font-mono-tabular text-xs text-accent mt-0.5">
                      Target: {card.outputMeta}
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPresetJumpId(card.presetId);
                        navigate('/workspace');
                      }}
                      className="inline-flex items-center min-h-11 sm:min-h-0 text-xs font-semibold text-ink hover:text-accent underline underline-offset-4 cursor-pointer"
                    >
                      Try with studio samples
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Transparent Pricing Preview */}
      <section className="border-t border-hairline bg-surface">
        <div className="mx-auto max-w-[1200px] px-6 py-20">
          <div className="max-w-2xl mb-12 space-y-3">
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink text-balance">
              Start free with full processing power. Upgrade when your volume scales.
            </h2>
            <p className="text-base text-ink-secondary">
              Every plan includes JPEG, PNG, and WebP conversion, proportion-safe cropping, and ZIP exports.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {(['free', 'pro'] as const).map((tierKey) => {
              const plan = PRICING_CONFIG.plans[tierKey];
              const isPro = tierKey === 'pro';
              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl border p-8 flex flex-col justify-between gap-8 ${
                    isPro ? 'border-accent bg-elevated/50' : 'border-hairline bg-canvas'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <h3 className="font-display text-2xl font-bold text-ink">{plan.name}</h3>
                      <p className="font-mono-tabular text-2xl font-bold text-ink">
                        {plan.priceMonthlyMinor === 0
                          ? '$0'
                          : `${formatMinorCurrency(plan.priceMonthlyMinor)}/mo`}
                      </p>
                    </div>
                    <p className="text-sm text-ink-secondary">{plan.audience}</p>
                    <ul className="space-y-2.5 pt-4 border-t border-hairline">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5 text-sm text-ink">
                          <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(isPro ? '/billing' : '/workspace')}
                    className={`w-full py-3 px-4 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                      isPro
                        ? 'bg-accent text-accent-fg hover:bg-accent-hover'
                        : 'bg-surface border border-hairline text-ink hover:bg-elevated'
                    }`}
                  >
                    {isPro ? 'View Pro Plan Details' : 'Start Free in Workspace'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
