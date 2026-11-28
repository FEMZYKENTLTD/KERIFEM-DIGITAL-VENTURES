'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/lib/admin-auth';
import { parseOsmExtract } from '@/lib/growth/osm-import';

export async function importOsm(fields: FormData) {
  const db = await requireOwner();
  const path = '/admin/growth-os/prospects/import';
  const file = fields.get('osm_file');
  if (
    fields.get('osm_confirm') !== 'yes' ||
    !(file instanceof File) ||
    !file.size ||
    file.size > 1048576
  )
    redirect(`${path}?osm=invalid`);
  let result;
  try {
    result = parseOsmExtract(await file.text());
  } catch {
    redirect(`${path}?osm=invalid`);
  }
  if (!result.rows.length) redirect(`${path}?osm=empty`);
  const saved = await db.rpc('growth_import_prospects', { p_rows: result.rows });
  if (
    saved.error ||
    !saved.data ||
    !Number.isSafeInteger(saved.data.imported) ||
    !Number.isSafeInteger(saved.data.skipped)
  )
    redirect(`${path}?osm=failed`);
  revalidatePath('/admin/growth-os', 'layout');
  redirect(
    `${path}?osm=done&added=${saved.data.imported}&duplicates=${saved.data.skipped}&eligible=${result.eligible}`,
  );
}
