import type { Metadata, Viewport } from 'next';
import { DeferredFonts } from '@/components/DeferredFonts';
import './globals.css';
import { CorporateFooter, CorporateNav } from '@/components/Corporate';
import { Suspense } from 'react';
import Attribution from '@/components/Attribution';
import SiteTelemetry from '@/components/SiteTelemetry';
import AnalyticsTracker from '@/components/AnalyticsTracker';
import AnalyticsConsentProvider from '@/components/AnalyticsConsentProvider';
import GoogleTagManager from '@/components/GoogleTagManager';
import JsonLd from '@/components/seo/JsonLd';
import Reveal from '@/components/Reveal';
import { pageMetadata } from '@/lib/metadata';
import { BRAND, CONTACT, INDEXABLE, SITE_URL } from '@/lib/site';

export const metadata: Metadata = {
  ...pageMetadata('Digital Solutions & Intelligent Systems', BRAND.description, '/'),
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${BRAND.name} | Digital Solutions & Intelligent Systems`,
    template: `%s | ${BRAND.name}`,
  },
  robots: { index: INDEXABLE, follow: INDEXABLE },
};
export const viewport: Viewport = { colorScheme: 'light dark', themeColor: '#05081a' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-palette="luminous" suppressHydrationWarning>
      <head>
        {/* Web fonts are a progressive enhancement, not a render dependency.
            A blocking <link rel="stylesheet"> to fonts.googleapis.com delays
            first paint on every route and makes LCP hostage to a third-party
            origin (measured: 3.5s LCP on the homepage versus 1.0s on routes
            that painted before the sheet resolved). The media="print" +
            onLoad swap pattern paints immediately with the local fallback
            stack — Georgia for display, system-ui for text — and upgrades to
            Playfair Display / Poppins once they arrive. `display=swap` keeps
            already-painted text visible. If the fonts never load, the page is
            complete and on-brand; nothing breaks. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <noscript>
          <link
            href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&family=Poppins:wght@400;500;600;700&display=swap"
            rel="stylesheet"
          />
        </noscript>
        <DeferredFonts />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{const p=localStorage.getItem('kerifem-palette-v3');const colors={luminous:'#05081a',obsidian:'#0b1321',champagne:'#191207',stage:'#f6f8fc'};if(Object.prototype.hasOwnProperty.call(colors,p)){document.documentElement.dataset.palette=p;const m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',colors[p])}}catch{}",
          }}
        />
      </head>
      <body className="bg-ink text-white antialiased">
        <div className="palette-side-lights" aria-hidden="true" />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-gold focus:p-4 focus:text-ink"
        >
          Skip to main content
        </a>
        <CorporateNav />
        <main id="main">{children}</main>
        <Reveal />
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: BRAND.name,
            description: BRAND.description,
            email: CONTACT.email.primary,
            sameAs: Object.values(CONTACT.social),
            ...(INDEXABLE ? { url: SITE_URL } : {}),
          }}
        />
        {INDEXABLE && (
          <JsonLd
            data={{
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: BRAND.name,
              url: SITE_URL,
              description: BRAND.description,
              inLanguage: 'en',
              publisher: {
                '@type': 'Organization',
                name: BRAND.name,
              },
            }}
          />
        )}
        <AnalyticsConsentProvider>
          <GoogleTagManager />
          <CorporateFooter />
          <AnalyticsTracker />
          <Suspense fallback={null}>
            <Attribution />
          </Suspense>
          {process.env.VERCEL_ENV === 'production' && <SiteTelemetry />}
        </AnalyticsConsentProvider>
      </body>
    </html>
  );
}
