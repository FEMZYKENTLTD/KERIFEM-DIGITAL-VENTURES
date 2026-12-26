export const GTM_CONTAINER_ID = 'GTM-K68RVPZB';
export const GTM_DATA_LAYER_EVENT = 'kerifem_analytics_event';
export const GTM_PRODUCTION_ORIGIN = 'https://kerifem-digital-ventures.vercel.app';
export const GTM_SCRIPT_ID = 'kerifem-google-tag-manager';

export type GtmConsentState = 'granted' | 'denied';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __kerifemGtmLayerInitialized?: boolean;
    __kerifemGtmStartQueued?: boolean;
    __kerifemGtmScriptAdded?: boolean;
    __kerifemGtmConsentState?: GtmConsentState;
  }
}
