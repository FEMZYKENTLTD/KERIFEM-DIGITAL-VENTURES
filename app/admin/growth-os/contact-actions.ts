'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { paidProvidersAllowed } from '@/lib/growth/cost-policy';
import { requireOwner } from '@/lib/admin-auth';
import { hunterDomain, searchDomainContacts } from '@/lib/growth/hunter';

export async function findHunterContacts(id: string, fields: FormData) {
  const db = await requireOwner();
  if (!z.string().uuid().safeParse(id).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${id}`;
  if (!paidProvidersAllowed()) redirect(`${path}?notice=contact-free-only`);
  if (fields.get('confirm') !== 'yes') redirect(`${path}?notice=contact-confirm`);
  if (!process.env.HUNTER_API_KEY || process.env.HUNTER_FREE_DISCOVERY_ENABLED !== 'true')
    redirect(`${path}?notice=contact-config`);
  const prospect = await db
    .from('growth_prospects')
    .select('website,stage')
    .eq('id', id)
    .maybeSingle();
  let domain = '';
  try {
    const url = new URL(prospect.data?.website || '');
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password &&
      !url.port
    )
      domain = url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    /* Invalid website. */
  }
  if (
    prospect.error ||
    !prospect.data ||
    prospect.data.stage === 'suppressed' ||
    !hunterDomain.safeParse(domain).success
  )
    redirect(`${path}?notice=contact-website`);
  // A durable slot is required before spending any provider credits.
  const start = await db.rpc('growth_begin_hunter_contacts', { p_prospect: id });
  if (start.error || start.data !== true) redirect(`${path}?notice=contact-limit`);
  let contacts;
  try {
    contacts = await searchDomainContacts(domain, process.env.HUNTER_API_KEY);
  } catch {
    redirect(`${path}?notice=contact-error`);
  }
  if (!contacts.length) redirect(`${path}?notice=contact-empty`);
  // Ignore duplicates, never overwrite previously reviewed records.
  const rows = Array.from(
    new Map(contacts.map((c) => [c.email, { ...c, prospect_id: id }])).values(),
  );
  const saved = await db
    .from('growth_hunter_contacts')
    .upsert(rows, { onConflict: 'prospect_id,email', ignoreDuplicates: true });
  if (saved.error) redirect(`${path}?notice=contact-save-failed`);
  revalidatePath(path);
  redirect(`${path}?notice=contacts-saved`);
}
