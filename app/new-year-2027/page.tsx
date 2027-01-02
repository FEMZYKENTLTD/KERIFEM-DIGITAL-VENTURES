import ExperienceShell from '@/components/new-year/ExperienceShell';

/**
 * THE YEAR WE MADE IT. — Dedicated immersive route.
 *
 * The entire experience is a single, self-contained client component that owns
 * its own full-screen environment, navigation and progression. No ordinary
 * KERIFEM navigation is rendered here (gated by SiteChromeGate in the root
 * layout); a discreet exit control returns the visitor to the main site.
 */
export default function NewYear2027Page() {
  return <ExperienceShell />;
}
