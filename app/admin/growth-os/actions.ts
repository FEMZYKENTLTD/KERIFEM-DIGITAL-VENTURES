'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';
import { prospectSchema, stages } from '@/lib/growthos';
import { findPossibleDuplicates } from '@/lib/growth/dedupe';

export async function saveProspect(id: string, fields: FormData) {
  const client = await requireOwner();
  if (id !== 'new' && !z.string().uuid().safeParse(id).success)
    redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${id}`;
  const parsed = prospectSchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect(`${path}?notice=invalid`);

  // Creating only: surface likely duplicates before anything is inserted.
  if (id === 'new' && fields.get('confirmDuplicate') !== 'yes') {
    const { data: existing } = await client
      .from('growth_prospects')
      .select('id,name,website,email,location,stage')
      .order('created_at', { ascending: false })
      .limit(500);
    const matches = findPossibleDuplicates(
      {
        name: parsed.data.name,
        website: parsed.data.website,
        email: parsed.data.email,
        phone: '', // phone is captured on contacts, not prospects
        location: parsed.data.location,
      },
      existing ?? [],
    );
    if (matches.length) {
      const best = matches[0];
      const match = (existing ?? [])[best.index];
      const reasons = encodeURIComponent(best.reasons.join(', '));
      redirect(
        `/admin/growth-os/prospects/new?notice=duplicate&match=${match.id}&reasons=${reasons}`,
      );
    }
  }

  const result =
    id === 'new'
      ? await client.from('growth_prospects').insert(parsed.data).select('id').single()
      : await client
          .from('growth_prospects')
          .update(parsed.data)
          .eq('id', id)
          .select('id')
          .single();
  if (result.error || !result.data) redirect(`${path}?notice=failed`);
  // Audit trail is handled by the growth_log_prospect database trigger
  // (records created / updated / stage_changed with the acting user id).

  revalidatePath('/admin/growth-os', 'layout');
  redirect(`/admin/growth-os/prospects/${result.data.id}?notice=saved`);
}
export async function deleteProspect(id: string, fields: FormData) {
  const client = await requireOwner();
  if (!z.string().uuid().safeParse(id).success) redirect('/admin/growth-os/prospects');
  const path = `/admin/growth-os/prospects/${id}`;
  if (fields.get('confirmation') !== 'DELETE') redirect(`${path}?notice=delete-confirm`);
  const { data, error } = await client.rpc('growth_delete_prospect', { p_prospect: id });
  if (error || data !== true) redirect(`${path}?notice=delete-failed`);
  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/prospects?notice=deleted');
}

export async function changeStage(id: string, fields: FormData) {
  const client = await requireOwner();
  if (!z.string().uuid().safeParse(id).success) redirect('/admin/growth-os/prospects');
  const stage = String(fields.get('stage') || '');
  if (!stages.some(([value]) => value === stage))
    redirect(`/admin/growth-os/prospects/${id}?notice=invalid`);
  const { data, error } = await client
    .from('growth_prospects')
    .update({ stage })
    .eq('id', id)
    .select('id')
    .single();
  if (error || !data) redirect(`/admin/growth-os/prospects/${id}?notice=failed`);
  // Stage changes are audited by the growth_log_prospect database trigger.
  revalidatePath('/admin/growth-os', 'layout');
  redirect(`/admin/growth-os/prospects/${id}?notice=saved`);
}
