import React, { useState } from 'react';
import {
  CreditCard,
  FolderClock,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { BRAND_CONFIG } from '../config/brand';
import { useApp, type AppRoute } from '../context/AppContext';
import { EN_COPY } from '../i18n/en';
import { OfflineIndicator, PWAInstallButton } from './PwaUI';

export function PublicShell({ children }: { children: React.ReactNode }) {
  const { route, navigate, theme, toggleTheme, firebaseUser } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ label: string; to: AppRoute }> = [
    { label: EN_COPY.nav.features, to: '/features' },
    { label: EN_COPY.nav.pricing, to: '/pricing' },
    { label: EN_COPY.nav.workspace, to: '/workspace' },
    { label: EN_COPY.nav.help, to: '/help' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
              navigate('/');
            }}
            className="font-display text-xl font-bold tracking-tight text-ink whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          >
            {BRAND_CONFIG.name}
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-7">
            {navItems.map((item) => {
              const active = route === item.to;
              return (
                <a
                  key={item.to}
                  href={item.to}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(item.to);
                  }}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${
                    active
                      ? 'text-ink underline underline-offset-8 decoration-accent decoration-2'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action on desktop, menu toggle on mobile */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex items-center">
              <PWAInstallButton variant="header" />
            </div>
            <button
              type="button"
              onClick={() => navigate(firebaseUser ? '/dashboard' : '/workspace')}
              className="hidden md:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold rounded-lg bg-accent text-accent-fg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {firebaseUser ? 'Go to Dashboard' : 'Start Preparing'}
            </button>

            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-lg border border-hairline text-ink hover:bg-elevated cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-hairline bg-surface px-4 sm:px-6 py-4 space-y-1 max-h-[calc(100dvh-4rem)] overflow-y-auto">
            {navItems.map((item) => (
              <a
                key={item.to}
                href={item.to}
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  navigate(item.to);
                }}
                className="flex items-center min-h-11 px-2 rounded-lg text-sm font-medium text-ink hover:text-accent hover:bg-elevated/60"
              >
                {item.label}
              </a>
            ))}
            <div className="pt-3 mt-2 border-t border-hairline space-y-2.5">
              <PWAInstallButton
                variant="mobile-menu"
                onAction={() => setMobileMenuOpen(false)}
              />
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate(firebaseUser ? '/dashboard' : '/auth');
                  }}
                  className="flex-1 min-h-11 py-2.5 px-4 text-sm font-semibold rounded-lg bg-accent text-accent-fg text-center cursor-pointer"
                >
                  {firebaseUser ? 'Dashboard' : 'Sign In'}
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle color theme"
                  className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-lg border border-hairline text-ink cursor-pointer"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <OfflineIndicator />

      <main className="flex-1">{children}</main>

      <footer className="border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="font-display text-base font-bold text-ink">{BRAND_CONFIG.name}</p>
            <p className="text-xs text-ink-secondary">
              © {BRAND_CONFIG.copyrightYear} {BRAND_CONFIG.legalName} · Batch image preparation for global creators.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-secondary">
            <a
              href="/features"
              onClick={(e) => {
                e.preventDefault();
                navigate('/features');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Features
            </a>
            <a
              href="/pricing"
              onClick={(e) => {
                e.preventDefault();
                navigate('/pricing');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Pricing
            </a>
            <a
              href="/help"
              onClick={(e) => {
                e.preventDefault();
                navigate('/help');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Help & FAQ
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                navigate('/privacy');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Privacy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                navigate('/terms');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Terms
            </a>
            <a
              href="/contact"
              onClick={(e) => {
                e.preventDefault();
                navigate('/contact');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              Contact
            </a>
            <a
              href="/auth"
              onClick={(e) => {
                e.preventDefault();
                navigate('/auth');
              }}
              className="inline-flex items-center min-h-11 sm:min-h-0 px-1 hover:text-ink transition-colors"
            >
              {firebaseUser ? 'Account' : 'Sign In'}
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-0 px-1 text-xs text-ink-secondary hover:text-ink cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

const ROUTE_TITLES: Record<AppRoute, string> = {
  '/': 'Home',
  '/features': 'Features',
  '/pricing': 'Pricing',
  '/help': 'Help & FAQ',
  '/privacy': 'Privacy Policy',
  '/terms': 'Terms of Service',
  '/contact': 'Contact',
  '/auth': 'Sign In',
  '/workspace': 'Batch Workspace',
  '/dashboard': 'Dashboard',
  '/history': 'Image History & Exports',
  '/billing': 'Subscription & Billing',
  '/settings': 'Account Settings',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { route, navigate, theme, toggleTheme, firebaseUser, account, signOut } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const sidebarItems: Array<{ label: string; to: AppRoute; icon: React.ReactNode }> = [
    { label: 'Workspace', to: '/workspace', icon: <Layers className="w-4 h-4" /> },
    { label: 'Dashboard', to: '/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { label: 'History', to: '/history', icon: <FolderClock className="w-4 h-4" /> },
    { label: 'Billing', to: '/billing', icon: <CreditCard className="w-4 h-4" /> },
    { label: 'Settings', to: '/settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const monthlyUsed = account?.usage.monthlyUsed ?? 0;
  const monthlyLimit = account?.usage.monthlyLimit ?? 50;
  const usagePct = Math.min(100, Math.round((monthlyUsed / Math.max(1, monthlyLimit)) * 100));

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="h-16 shrink-0 px-5 flex items-center justify-between border-b border-hairline">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setSidebarOpen(false);
            navigate('/');
          }}
          className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap"
        >
          {BRAND_CONFIG.name}
        </a>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 -mr-2 rounded-lg text-ink-secondary hover:text-ink hover:bg-elevated cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Application" className="flex-1 overflow-y-auto p-3 space-y-1">
        {sidebarItems.map((item) => {
          const active = route === item.to;
          return (
            <button
              key={item.to}
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                navigate(item.to);
              }}
              className={`w-full min-h-11 flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-elevated text-ink border border-hairline'
                  : 'text-ink-secondary hover:text-ink hover:bg-elevated/60'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 p-4 border-t border-hairline space-y-3">
        <PWAInstallButton variant="sidebar" onAction={() => setSidebarOpen(false)} />
        {firebaseUser ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-secondary">Monthly quota</span>
                <span className="font-mono-tabular text-ink">
                  {monthlyUsed}/{monthlyLimit}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
                <div
                  className="h-full bg-accent transition-all"
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              <p className="text-xs text-ink-muted">
                {account?.plan.name ?? 'Free'} plan · {account?.usage.remaining ?? 50} remaining
              </p>
            </div>

            <div className="pt-2 border-t border-hairline flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink truncate">
                  {account?.user.displayName || firebaseUser.displayName || 'Creator Account'}
                </p>
                <p className="text-xs text-ink-muted truncate">{firebaseUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSidebarOpen(false);
                  void signOut();
                }}
                aria-label="Sign out"
                title="Sign out"
                className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink hover:bg-elevated shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs text-ink-secondary">
              Guest preview mode. Sign in to sync batches, usage limits, and exports.
            </p>
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                navigate('/auth');
              }}
              className="w-full min-h-11 py-2.5 px-3 rounded-lg bg-accent text-accent-fg text-xs font-semibold hover:bg-accent-hover cursor-pointer"
            >
              Sign In or Register
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-hairline bg-surface sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer (z-50 sits strictly above CookieNotice z-30) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation drawer"
        >
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-surface border-r border-hairline h-full z-10 overflow-y-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-16 px-4 sm:px-6 pt-[env(safe-area-inset-top)] border-b border-hairline bg-canvas/90 backdrop-blur-md sticky top-0 z-20 flex items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation sidebar"
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-lg border border-hairline text-ink hover:bg-elevated cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-ink-muted hidden sm:inline shrink-0">{BRAND_CONFIG.name}</span>
              <span className="text-ink-muted hidden sm:inline shrink-0">/</span>
              <h1 className="font-display font-semibold text-ink truncate">
                {ROUTE_TITLES[route]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden sm:flex items-center">
              <PWAInstallButton variant="header" />
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-lg border border-hairline text-ink-secondary hover:text-ink hover:bg-elevated cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {route !== '/workspace' && (
              <button
                type="button"
                onClick={() => navigate('/workspace')}
                className="min-h-11 sm:min-h-0 px-4 py-2.5 sm:py-2 rounded-lg bg-accent text-accent-fg text-xs font-semibold hover:bg-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
              >
                New Batch
              </button>
            )}
          </div>
        </header>

        <OfflineIndicator />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8 max-w-[1280px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export function CookieNotice() {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('ff_cookie_ack') === '1';
    } catch {
      return false;
    }
  });
  const { navigate } = useApp();

  if (dismissed) return null;

  return (
    <div
      role="region"
      aria-label="Cookie and privacy preference"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 sm:left-auto sm:right-4 z-30 sm:max-w-md rounded-lg border border-hairline bg-surface/95 backdrop-blur-md px-3.5 py-2 shadow-lg"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-ink-secondary min-w-0">
          Essential session storage only.{' '}
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              navigate('/privacy');
            }}
            className="inline-flex items-center min-h-11 sm:min-h-0 px-1 text-ink underline underline-offset-2 hover:text-accent"
          >
            Privacy
          </a>
        </p>
        <button
          type="button"
          onClick={() => {
            try {
              window.localStorage.setItem('ff_cookie_ack', '1');
            } catch {
              // ignore storage failures
            }
            setDismissed(true);
          }}
          className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-0 px-4 py-2 sm:px-3 sm:py-1 rounded-md bg-elevated border border-hairline text-xs font-medium text-ink hover:bg-accent hover:text-accent-fg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          OK
        </button>
      </div>
    </div>
  );
}
