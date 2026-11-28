import { services } from './services';

/** [slug, label] pairs for campaign service selection (public service pages live at /services/<slug>). */
export const SERVICES_FOR_CAMPAIGN = services.map(([slug, label]) => [slug, label] as const);
