'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';
import { enquiryStore, type Enquiry } from '@/lib/enquiry-store';
import { findPossibleDuplicates } from '@/lib/growth/dedupe';
import type { Attribution } from '@/lib/attribution';

/**
 * Promote an enquiry into a GrowthOS prospect.
 *
 * The enquiry payload's first-touch attribution travels with it into the prospect's
 * notes, so campaign UTM data survives the enquiry → CRM → pipeline path end to end.
 * Never promotes automatically — this only runs from an explicit owner action on the
 * enquiry detail page.
 */
export async function promoteEnquiryToProspect(id: string, formData: FormData) {
  const returnPath = `/admin/enquiries/${id}`;
  if (!z.string().uuid().safeParse(id).success) redirect(`${returnPath}?notice=invalid`);
  const db = await requireOwner();

  let row: Enquiry | undefined;
  try {
    const response = await enquiryStore(
      `?id=eq.${id}&select=id,created_at,payload,deleted_at`,
    );
    [row] = (await response.json()) as Enquiry[];
  } catch {
    redirect(`${returnPath}?notice=promote-unavailable`);
  }
  if (!row || row.deleted_at) redirect(`${returnPath}?notice=promote-unavailable`);

  const payload = row.payload;
  const attribution = (payload.attribution ?? {}) as Attribution;
  const attributionLine =
    Object.keys(attribution).length > 0
      ? [
          '',
          '— Attribution (first touch) —',
          `Source: ${attribution.source ?? 'Direct'}`,
          `Medium: ${attribution.medium ?? '—'}`,
          `Campaign: ${attribution.campaign ?? '—'}`,
          `Content: ${attribution.content ?? '—'}`,
          `Term: ${attribution.term ?? '—'}`,
          `Landing: ${attribution.landing ?? '—'}`,
          `Captured: ${attribution.capturedAt ?? '—'}`,
        ].join('\n')
      : '\n— Attribution: none captured (direct visit) —';

  const notes = [
    'Promoted from a website enquiry (do not re-contact without permission).',
    `Enquiry: ${row.id} (${row.created_at})`,
    `Service requested: ${payload.service}`,
    `Budget: ${payload.budget ?? 'Not specified'}`,
    `Timeline: ${payload.timeline}`,
    `Preferred contact method: ${payload.contactMethod}`,
    `Phone/WhatsApp: ${payload.phone}`,
    '',
    '— Message —',
    payload.message.slice(0, 4000),
    attributionLine,
  ].join('\n');

  const name =
    payload.projectTitle?.trim() ||
    `Website enquiry — ${payload.name.trim()}`;
  const website =
    payload.reference && /^https?:\/\//i.test(payload.reference) ? payload.reference : '';

  // Respect the same duplicate guard as manual prospect creation.
  if (formData.get('confirmDuplicate') !== 'yes') {
    const { data: existing } = await db
      .from('growth_prospects')
      .select('id,name,website,email,location,stage')
      .order('created_at', { ascending: false })
      .limit(500);
    const matches = findPossibleDuplicates(
      { name, website, email: payload.email, location: payload.country },
      existing ?? [],
    );
    if (matches.length) {
      const best = matches[0];
      const match = (existing ?? [])[best.index];
      const reasons = encodeURIComponent(best.reasons.join(', '));
      redirect(`${returnPath}?notice=duplicate&match=${match.id}&reasons=${reasons}`);
    }
  }

  const { error } = await db.from('growth_prospects').insert({
    name: name.slice(0, 160),
    website,
    industry: '',
    location: (payload.country ?? '').slice(0, 160),
    email: payload.email.trim().toLowerCase().slice(0, 254),
    email_source: '',
    notes: notes.slice(0, 5000),
  });

  if (error) redirect(`${returnPath}?notice=promote-failed`);
  revalidatePath('/admin/growth-os', 'layout');
  redirect(`${returnPath}?notice=promoted`);
}
