'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  ANALYTICS_CONSENT_CHANGE_EVENT,
  ANALYTICS_CONSENT_KEY,
  clearAnalyticsTrackingData,
  readAnalyticsConsent,
  saveAnalyticsConsent,
  type AnalyticsConsentChoice,
} from '@/lib/analytics/consent';

type AnalyticsConsentContextValue = {
  enabled: boolean;
  choice: AnalyticsConsentChoice | null;
  choose: (choice: AnalyticsConsentChoice) => void;
  openSettings: () => void;
};

const AnalyticsConsentContext = createContext<AnalyticsConsentContextValue | null>(null);

export function useAnalyticsConsent() {
  return useContext(AnalyticsConsentContext)?.enabled ?? false;
}

function useAnalyticsConsentControls() {
  const value = useContext(AnalyticsConsentContext);
  if (!value)
    throw new Error('Analytics consent controls must be used inside AnalyticsConsentProvider.');
  return value;
}

export function PrivacySettingsButton() {
  const { openSettings } = useAnalyticsConsentControls();
  return (
    <button type="button" className="privacy-settings-button" onClick={openSettings}>
      Privacy settings
    </button>
  );
}

function AnalyticsConsentPrompt({
  ready,
  open,
  choice,
  onChoose,
  onClose,
}: {
  ready: boolean;
  open: boolean;
  choice: AnalyticsConsentChoice | null;
  onChoose: (choice: AnalyticsConsentChoice) => void;
  onClose: () => void;
}) {
  const pathname = usePathname();
  if (!ready || !open || pathname === '/admin' || pathname.startsWith('/admin/')) return null;

  return (
    <aside
      className="analytics-consent"
      aria-labelledby="analytics-consent-title"
      aria-describedby="analytics-consent-description"
    >
      <div className="analytics-consent-copy">
        <p className="analytics-consent-kicker">PRIVACY CHOICE</p>
        <h2 id="analytics-consent-title">Optional analytics</h2>
        <p id="analytics-consent-description">
          Allow to enable first-party visit and campaign measurement and, on the official production
          site, the consent-gated Google Tag Manager container for Google Analytics 4 plus Vercel
          Analytics and Speed Insights. Only allowlisted public paths and screened campaign labels
          are shared; enquiry contents and budget-coded quote receipts are excluded. Decline to keep
          optional analytics off. The site and enquiry form work either way.
        </p>
        {choice ? (
          <p className="analytics-consent-current">
            Current choice:{' '}
            {choice === 'accepted' ? 'optional analytics allowed' : 'optional analytics declined'}.
            You can change it here or from Privacy settings in the footer.
          </p>
        ) : (
          <p className="analytics-consent-current">
            Nothing is measured or stored for analytics until you choose Allow.
          </p>
        )}
        <a href="/cookie-policy" className="analytics-consent-policy">
          Read the Cookie Policy
        </a>
      </div>
      <div className="analytics-consent-actions">
        <button
          type="button"
          className="analytics-consent-accept"
          onClick={() => onChoose('accepted')}
        >
          Allow optional analytics
        </button>
        <button
          type="button"
          className="analytics-consent-decline"
          onClick={() => onChoose('declined')}
        >
          Decline optional analytics
        </button>
        {choice ? (
          <button type="button" className="analytics-consent-close" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
    </aside>
  );
}

export default function AnalyticsConsentProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<AnalyticsConsentChoice | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const stored = readAnalyticsConsent();
    if (stored !== 'accepted') {
      clearAnalyticsTrackingData();
      window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_CHANGE_EVENT, { detail: stored }));
    }
    setChoice(stored);
    setOpen(stored === null);
    setReady(true);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== ANALYTICS_CONSENT_KEY && event.key !== null) return;
      const next = readAnalyticsConsent(event.newValue);
      if (next !== 'accepted') clearAnalyticsTrackingData();
      window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_CHANGE_EVENT, { detail: next }));
      setChoice(next);
      setOpen(next === null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const choose = useCallback((next: AnalyticsConsentChoice) => {
    saveAnalyticsConsent(next);
    setChoice(next);
    setOpen(false);
  }, []);
  const openSettings = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  const value = useMemo(
    () => ({ enabled: choice === 'accepted', choice, choose, openSettings }),
    [choice, choose, openSettings],
  );

  return (
    <AnalyticsConsentContext.Provider value={value}>
      {children}
      <AnalyticsConsentPrompt
        ready={ready}
        open={open}
        choice={choice}
        onChoose={choose}
        onClose={close}
      />
    </AnalyticsConsentContext.Provider>
  );
}
