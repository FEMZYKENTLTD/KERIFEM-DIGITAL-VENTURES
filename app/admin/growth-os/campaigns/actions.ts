'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOwner } from '@/lib/admin-auth';
import { CAMPAIGN_STATUSES, campaignSchema } from '@/lib/campaigns';

export async function saveCampaign(fields: FormData) {
  const client = await requireOwner();
  const parsed = campaignSchema.safeParse(Object.fromEntries(fields));
  if (!parsed.success) redirect('/admin/growth-os/campaigns?notice=invalid');
  const { starts_on, ends_on, ...rest } = parsed.data;
  if (starts_on && ends_on && starts_on > ends_on)
    redirect('/admin/growth-os/campaigns?notice=dates');
  const row = {
    ...rest,
    starts_on: starts_on || null,
    ends_on: ends_on || null,
    utm_campaign: rest.utm_campaign || rest.slug,
  };
  const { error } = await client.from('growth_campaigns').insert(row);
  if (error)
    redirect(
      `/admin/growth-os/campaigns?notice=${error.code === '23505' ? 'slug-taken' : 'failed'}`,
    );
  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/campaigns?notice=saved');
}

export async function changeCampaignStatus(id: string, fields: FormData) {
  const client = await requireOwner();
  if (!z.string().uuid().safeParse(id).success)
    redirect('/admin/growth-os/campaigns?notice=invalid');
  const status = String(fields.get('status') || '');
  if (!CAMPAIGN_STATUSES.includes(status as (typeof CAMPAIGN_STATUSES)[number]))
    redirect('/admin/growth-os/campaigns?notice=invalid');
  const { error } = await client
    .from('growth_campaigns')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) redirect('/admin/growth-os/campaigns?notice=failed');
  revalidatePath('/admin/growth-os', 'layout');
  redirect('/admin/growth-os/campaigns?notice=saved');
}
