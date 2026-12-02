import React, { useState } from 'react';
import { Check, CheckCircle2, Loader2 } from 'lucide-react';
import { BRAND_CONFIG } from '../config/brand';
import { PRICING_CONFIG, formatMinorCurrency } from '../config/plans';
import { PUBLISHING_PRESETS } from '../config/presets';
import { useApp } from '../context/AppContext';
import { apiFetch } from '../platform';

export function FeaturesPage() {
  const { navigate, setPresetJumpId } = useApp();

  return (
    <div className="mx-auto max-w-[1100px] px-6 py-16 space-y-16">
      <header className="max-w-2xl space-y-4">
        <h1 className="font-display text-4xl font-bold tracking-tight text-ink text-balance">
          Built for repeatable, distortion-free batch preparation.
        </h1>
        <p className="text-base text-ink-secondary leading-relaxed">
          {BRAND_CONFIG.name} focuses on the single workflow creators and merchants repeat daily: validating, sizing, compressing, and exporting clean image batches.
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {[
          {
            num: '01',
            title: 'Magic-Byte Upload Verification',
            desc: 'Files are inspected by binary header bytes for JPEG, PNG, and WebP signatures before processing, preventing broken or mislabeled uploads.',
          },
          {
            num: '02',
            title: 'Cover Crop & Fit Padding',
            desc: 'Choose centered aspect-ratio cropping to fill frames cleanly, or Fit mode with configurable margin padding and custom background fills.',
          },
          {
            num: '03',
            title: 'Off-Thread Web Worker Engine',
            desc: 'All image transformations run in browser Web Workers with OffscreenCanvas (and automatic Canvas fallback), keeping the UI responsive.',
          },
          {
            num: '04',
            title: 'Metadata Stripping & ZIP Bundles',
            desc: 'Re-encoding strips embedded EXIF/location tags by default. Export individually or as an organized ZIP bundle with a JSON manifest.',
          },
        ].map((item) => (
          <div key={item.num} className="rounded-xl border border-hairline bg-surface p-6 space-y-2.5">
            <p className="font-mono-tabular text-xs text-accent font-semibold">{item.num}</p>
            <h2 className="font-display text-xl font-semibold text-ink">{item.title}</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </div>

      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <h2 className="font-display text-2xl font-bold text-ink">Included Publishing Presets</h2>
          <button
            type="button"
            onClick={() => navigate('/workspace')}
            className="min-h-11 md:min-h-0 px-4 py-2.5 md:py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Open Workspace
          </button>
        </div>

        {/* Mobile Stacked Preset Cards (< md) */}
        <div className="md:hidden space-y-3">
          {PUBLISHING_PRESETS.map((preset) => (
            <article
              key={preset.id}
              className="rounded-xl border border-hairline bg-surface p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="font-display text-base font-semibold text-ink">{preset.name}</h3>
                  <p className="text-xs text-ink-secondary">{preset.note}</p>
                </div>
                <span className="shrink-0 px-2 py-1 rounded bg-elevated border border-hairline font-mono-tabular text-[11px] uppercase text-ink-secondary">
                  {preset.recommendedFormat}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-hairline">
                <div>
                  <p className="text-ink-muted">Dimensions</p>
                  <p className="font-mono-tabular text-ink mt-0.5">
                    {preset.width}×{preset.height}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Ratio</p>
                  <p className="font-mono-tabular text-ink mt-0.5">{preset.aspectRatioLabel}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Verified</p>
                  <p className="font-mono-tabular text-ink mt-0.5">{preset.lastVerified}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPresetJumpId(preset.id);
                  navigate('/workspace');
                }}
                className="w-full min-h-11 px-4 py-2.5 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-accent hover:border-accent cursor-pointer"
              >
                Launch in Workspace
              </button>
            </article>
          ))}
        </div>

        {/* Desktop & Tablet Table (>= md) */}
        <div className="hidden md:block rounded-xl border border-hairline bg-surface overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-xs text-ink-muted">
                <th className="py-3 px-4 font-medium">Preset</th>
                <th className="py-3 px-4 font-medium">Dimensions</th>
                <th className="py-3 px-4 font-medium">Aspect Ratio</th>
                <th className="py-3 px-4 font-medium">Format</th>
                <th className="py-3 px-4 font-medium">Last Verified</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-sm">
              {PUBLISHING_PRESETS.map((preset) => (
                <tr key={preset.id} className="hover:bg-elevated/40">
                  <td className="py-3 px-4 font-medium text-ink">{preset.name}</td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-ink-secondary">
                    {preset.width} × {preset.height}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-ink-secondary">
                    {preset.aspectRatioLabel}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-xs uppercase text-ink-secondary">
                    {preset.recommendedFormat}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-ink-muted">
                    {preset.lastVerified}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setPresetJumpId(preset.id);
                        navigate('/workspace');
                      }}
                      className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                    >
                      Launch
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function PricingPage() {
  const { navigate } = useApp();

  return (
    <div className="mx-auto max-w-[1000px] px-6 py-16 space-y-12">
      <header className="max-w-2xl space-y-3">
        <h1 className="font-display text-4xl font-bold tracking-tight text-ink">
          Straightforward pricing built for regular publishers.
        </h1>
        <p className="text-base text-ink-secondary">
          Start free without a card. Upgrade to Pro when you need larger batch sizes, higher monthly volume, and longer cloud retention.
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {(['free', 'pro'] as const).map((tierKey) => {
          const plan = PRICING_CONFIG.plans[tierKey];
          const isPro = tierKey === 'pro';
          return (
            <div
              key={plan.id}
              className={`rounded-2xl border p-8 flex flex-col justify-between gap-8 ${
                isPro ? 'border-accent bg-surface' : 'border-hairline bg-surface'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-2xl font-bold text-ink">{plan.name}</h2>
                  <p className="font-mono-tabular text-2xl font-bold text-ink">
                    {plan.priceMonthlyMinor === 0
                      ? '$0'
                      : `${formatMinorCurrency(plan.priceMonthlyMinor)}/mo`}
                  </p>
                </div>
                <p className="text-sm text-ink-secondary">{plan.audience}</p>
                <ul className="space-y-2.5 pt-4 border-t border-hairline">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm text-ink">
                      <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => navigate(isPro ? '/billing' : '/workspace')}
                className={`w-full min-h-11 py-3 px-4 rounded-lg text-sm font-semibold cursor-pointer ${
                  isPro
                    ? 'bg-accent text-accent-fg hover:bg-accent-hover'
                    : 'bg-elevated border border-hairline text-ink hover:border-accent'
                }`}
              >
                {isPro ? 'Upgrade to Pro' : 'Start Free'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HelpPage() {
  const faqs = [
    {
      q: 'Are my original photos ever overwritten or uploaded to your server to be resized?',
      a: 'No. All resizing, cropping, padding, and compression happen inside your browser using Web Workers. Your original files stay intact on your device.',
    },
    {
      q: 'What file types are supported?',
      a: 'JPEG/JPG, PNG, and WebP files. Every file is verified using binary magic-byte headers rather than trusting file extensions.',
    },
    {
      q: 'How does metadata stripping work?',
      a: 'When enabled (the default), images are re-encoded onto a fresh canvas buffer, removing EXIF camera and GPS location metadata from exported files.',
    },
    {
      q: 'What happens to my saved exports if a Pro subscription ends?',
      a: 'Existing exports remain downloadable for their retention period rather than being locked immediately upon expiry.',
    },
  ];

  return (
    <div className="mx-auto max-w-[820px] px-6 py-16 space-y-10">
      <header className="space-y-3">
        <h1 className="font-display text-4xl font-bold tracking-tight text-ink">Help & FAQ</h1>
        <p className="text-base text-ink-secondary">
          Answers to common questions about image processing, presets, privacy, and billing.
        </p>
      </header>

      <div className="divide-y divide-hairline border-y border-hairline">
        {faqs.map((item) => (
          <div key={item.q} className="py-6 space-y-2">
            <h2 className="font-display text-lg font-semibold text-ink">{item.q}</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">{item.a}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-[820px] px-6 py-16 space-y-6">
      <h1 className="font-display text-4xl font-bold tracking-tight text-ink">Privacy Policy</h1>
      <p className="text-xs font-mono-tabular text-ink-muted">Effective Date: December 1, 2026</p>
      <div className="space-y-4 text-sm text-ink-secondary leading-relaxed">
        <p>
          {BRAND_CONFIG.legalName} operates {BRAND_CONFIG.name} with data minimization as a core engineering principle. Image transformations execute locally in your browser; raw originals are not stored on our application servers.
        </p>
        <p>
          When you sign in, we store your account identifier, email address, processing preferences, batch summary metadata, and metered usage records in PostgreSQL. If optional private object storage is enabled, processed exports are stored under user-scoped private keys and expire according to your plan retention window.
        </p>
        <p>
          You can export all account records as JSON or permanently delete your account and stored exports at any time from Account Settings, or contact {BRAND_CONFIG.privacyEmail}.
        </p>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="mx-auto max-w-[820px] px-6 py-16 space-y-6">
      <h1 className="font-display text-4xl font-bold tracking-tight text-ink">Terms of Service</h1>
      <p className="text-xs font-mono-tabular text-ink-muted">Effective Date: December 1, 2026</p>
      <div className="space-y-4 text-sm text-ink-secondary leading-relaxed">
        <p>
          By using {BRAND_CONFIG.name}, you confirm you hold the necessary rights to process and export the images you load into the workspace. You retain full ownership of all uploaded and exported assets.
        </p>
        <p>
          Publishing presets represent practical dimension defaults verified as of their listed verification date and are not official guarantees of third-party platform acceptance.
        </p>
        <p>
          Paid Pro subscriptions renew monthly until canceled through the billing management portal. Canceled subscriptions retain Pro limits until the end of the current paid billing period.
        </p>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, subject, message }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to send message.');
      }
      setSubmitted(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[640px] px-6 py-16 space-y-8">
      <header className="space-y-2">
        <h1 className="font-display text-4xl font-bold tracking-tight text-ink">Contact Support</h1>
        <p className="text-sm text-ink-secondary">
          Reach our engineering and billing team directly at {BRAND_CONFIG.supportEmail} or send a message below.
        </p>
      </header>

      {submitted && (
        <div role="status" className="rounded-xl border border-success/40 bg-success/10 p-4 text-sm text-ink flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
          <span>Your message has been logged. We will reply by email.</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs text-ink">
          {error}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="rounded-2xl border border-hairline bg-surface p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="contact-name" className="block text-xs font-medium text-ink-secondary">
              Name
            </label>
            <input
              id="contact-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="contact-email" className="block text-xs font-medium text-ink-secondary">
              Email
            </label>
            <input
              id="contact-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="contact-subject" className="block text-xs font-medium text-ink-secondary">
            Subject
          </label>
          <input
            id="contact-subject"
            type="text"
            required
            minLength={3}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full min-h-11 md:min-h-0 px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="contact-message" className="block text-xs font-medium text-ink-secondary">
            Message
          </label>
          <textarea
            id="contact-message"
            required
            minLength={10}
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-lg border border-hairline bg-canvas text-base md:text-sm text-ink"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full sm:w-auto min-h-11 px-5 py-3 rounded-lg bg-accent text-accent-fg text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>Send Message</span>
        </button>
      </form>
    </div>
  );
}
