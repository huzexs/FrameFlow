/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell, CookieNotice, PublicShell } from './components/Layout';
import { ServiceWorkerManager } from './components/PwaUI';
import { LandingPage } from './components/LandingPage';
import { WorkspacePage } from './components/WorkspacePage';
import { AuthPage } from './components/AuthPage';
import { DashboardPage } from './components/DashboardPage';
import { HistoryPage } from './components/HistoryPage';
import { BillingPage } from './components/BillingPage';
import { SettingsPage } from './components/SettingsPage';
import {
  ContactPage,
  FeaturesPage,
  HelpPage,
  PricingPage,
  PrivacyPage,
  TermsPage,
} from './components/PublicPages';

function AppRouter() {
  const { route } = useApp();

  const isAppRoute =
    route === '/workspace' ||
    route === '/dashboard' ||
    route === '/history' ||
    route === '/billing' ||
    route === '/settings';

  if (isAppRoute) {
    return (
      <AppShell>
        {route === '/workspace' && <WorkspacePage />}
        {route === '/dashboard' && <DashboardPage />}
        {route === '/history' && <HistoryPage />}
        {route === '/billing' && <BillingPage />}
        {route === '/settings' && <SettingsPage />}
      </AppShell>
    );
  }

  return (
    <PublicShell>
      {route === '/' && <LandingPage />}
      {route === '/features' && <FeaturesPage />}
      {route === '/pricing' && <PricingPage />}
      {route === '/help' && <HelpPage />}
      {route === '/privacy' && <PrivacyPage />}
      {route === '/terms' && <TermsPage />}
      {route === '/contact' && <ContactPage />}
      {route === '/auth' && <AuthPage />}
    </PublicShell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
      <ServiceWorkerManager />
      <CookieNotice />
    </AppProvider>
  );
}
