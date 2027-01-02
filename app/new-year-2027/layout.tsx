import type { Metadata, Viewport } from 'next';
import { BRAND, SITE_URL } from '@/lib/site';
import './new-year.css';

const ROUTE = '/new-year-2027';
const OG_IMAGE = `${SITE_URL}${ROUTE}/og.png`;

export const metadata: Metadata = {
  // Use an absolute title so the root layout's `%s | KERIFEM DIGITAL VENTURES`
  // template does not append a redundant brand suffix.
  title: {
    absolute: 'THE YEAR WE MADE IT. | Happy New Year 2027 - KERIFEM DIGITAL VENTURES',
  },
  description:
    'A cinematic interactive journey through twelve months of faith, resilience, love and gratitude, celebrating the arrival of 2027.',
  alternates: {
    canonical: `${SITE_URL}${ROUTE}`,
  },
  openGraph: {
    title: 'THE YEAR WE MADE IT. | Happy New Year 2027 - KERIFEM DIGITAL VENTURES',
    description:
      'A cinematic interactive journey through twelve months of faith, resilience, love and gratitude, celebrating the arrival of 2027.',
    type: 'website',
    siteName: BRAND.name,
    url: `${SITE_URL}${ROUTE}`,
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: 'THE YEAR WE MADE IT. — A KERIFEM DIGITAL VENTURES New Year 2027 production',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'THE YEAR WE MADE IT. | Happy New Year 2027 - KERIFEM DIGITAL VENTURES',
    description:
      'A cinematic interactive journey through twelve months of faith, resilience, love and gratitude, celebrating the arrival of 2027.',
    images: [OG_IMAGE],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: '#050505',
  width: 'device-width',
  initialScale: 1,
};

export default function NewYearLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
    </>
  );
}
