'use client';

/**
 * First-party analytics client. Anonymous, privacy-conscious:
 * - no events or identifiers are created/sent before explicit analytics opt-in
 * - session id: random, 30-minute rolling window, sessionStorage only
 * - visitor id: random first-party id, localStorage only, no fingerprinting
 * - no IP collection by this client; the first-party collector remains a separate destination
 * - optional GTM forwarding is handled independently through a consent-gated sanitized dataLayer
 */
import { ANALYTICS_CONSENT_CHANGE_EVENT, analyticsConsentGranted } from './consent';
import { ATTRIBUTION_KEY, parseAttribution, sanitizeStoredAttribution } from '../attribution';
import { pushGoogleTagManagerEvent } from './google-tag-manager';
import {
  isSafeAnalyticsId,
  isSafeAnalyticsPath,
  sanitizeCampaignValue,
  sanitizeReferrerHost,
  type CampaignField,
} from './privacy';
export const SESSION_KEY = 'kerifem-analytics-session-v1';
export const VISITOR_KEY = 'kerifem-analytics-visitor-v1';
export const SCROLL_KEY = 'kerifem-analytics-scroll-v1';
export const ATTRIBUTION_STORAGE = ATTRIBUTION_KEY;

const SESSION_TTL = 30 * 60 * 1000;
const id = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

let memorySession: { id: string; lastActive: number } | null = null;
let memoryVisitor: string | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener(ANALYTICS_CONSENT_CHANGE_EVENT, (event) => {
    if ((event as CustomEvent<string | null>).detail !== 'accepted') {
      memorySession = null;
      memoryVisitor = null;
    }
  });
}

export function getSessionId(now = Date.now()): string {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: unknown; lastActive?: unknown };
      const lastActive = parsed?.lastActive;
      if (
        isSafeAnalyticsId(parsed?.id) &&
        typeof lastActive === 'number' &&
        Number.isFinite(lastActive) &&
        lastActive <= now &&
        now - lastActive < SESSION_TTL
      ) {
        const active = { id: parsed.id, lastActive: now };
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(active));
        return active.id;
      }
    }
    const fresh = { id: id(), lastActive: now };
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(fresh));
    return fresh.id;
  } catch {
    if (!memorySession || now - memorySession.lastActive >= SESSION_TTL) {
      memorySession = { id: id(), lastActive: now };
    } else {
      memorySession.lastActive = now;
    }
    return memorySession.id;
  }
}

export function getVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (isSafeAnalyticsId(existing)) return existing;
    const fresh = id();
    window.localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    if (!memoryVisitor) memoryVisitor = id();
    return memoryVisitor;
  }
}

export function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    return sanitizeReferrerHost(new URL(document.referrer).hostname);
  } catch {
    return null;
  }
}

export function attribution(): Record<string, string | undefined> {
  if (!analyticsConsentGranted()) return {};
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE);
    let parsed = raw ? sanitizeStoredAttribution(JSON.parse(raw)) : undefined;
    if (!parsed) {
      const params = Object.fromEntries(new URLSearchParams(window.location.search).entries());
      parsed = parseAttribution(params, window.location.pathname) ?? undefined;
    }
    if (!parsed) return {};
    const pick = (key: keyof typeof parsed, field: CampaignField) =>
      sanitizeCampaignValue(parsed?.[key], 120, field) ?? undefined;
    return {
      utmSource: pick('source', 'source'),
      utmMedium: pick('medium', 'medium'),
      utmCampaign: pick('campaign', 'campaign'),
      utmContent: pick('content', 'content'),
      utmTerm: pick('term', 'term'),
    };
  } catch {
    return {};
  }
}

export function serviceFromPath(path: string): string | undefined {
  const match = /^\/services\/([a-z0-9-]+)/.exec(path);
  return match?.[1];
}

export type AnalyticsPayload = {
  event: string;
  path: string;
  scrollDepth?: number;
  engagementMs?: number;
  service?: string;
};

export function track(payload: AnalyticsPayload): void {
  if (typeof window === 'undefined' || !analyticsConsentGranted()) return;
  if (!isSafeAnalyticsPath(payload.path)) return;
  const path = payload.path;
  const campaign = attribution();
  const body = {
    event: payload.event,
    sessionId: getSessionId(),
    visitorId: getVisitorId(),
    path: path.slice(0, 300),
    referrerHost: referrerHost(),
    ...campaign,
    scrollDepth: payload.scrollDepth,
    engagementMs: payload.engagementMs,
    service: payload.service ?? serviceFromPath(path),
  };
  try {
    pushGoogleTagManagerEvent({
      event: payload.event,
      path,
      service: body.service,
      scrollDepth: payload.scrollDepth,
      engagementMs: payload.engagementMs,
      referrerHost: body.referrerHost,
      campaign: {
        source: campaign.utmSource,
        medium: campaign.utmMedium,
        campaign: campaign.utmCampaign,
        content: campaign.utmContent,
        term: campaign.utmTerm,
      },
    });
  } catch {
    // Third-party tag failures never block the first-party collector or page.
  }
  try {
    const blob = new Blob([JSON.stringify(body)], { type: 'application/json' });
    if (navigator.sendBeacon?.('/api/analytics/collect', blob)) return;
  } catch {
    // fall through to fetch
  }
  try {
    void fetch('/api/analytics/collect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    });
  } catch {
    // Analytics failures are invisible to the visitor.
  }
}
