import { services } from './services';
import { BUDGET_OPTIONS } from './budget';
export const SERVICE_OPTIONS = services.map(([, label]) => label);
export { BUDGET_OPTIONS };
export const CONTACT_METHODS = ['Email', 'WhatsApp', 'Phone'] as const;
export const TIMELINES = [
  'Within 2 weeks',
  'Within 1 month',
  '1–3 months',
  'More than 3 months',
  'Flexible',
] as const;
