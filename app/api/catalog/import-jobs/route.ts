import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withAuthApi } from '@/lib/api-utils';
import { createAdminClient } from '@/lib/supabase/admin';
import { scheduleCatalogImport } from '@/lib/catalog-import-scheduler';
import { logAuditActivity } from '@/lib/audit';
import { cleanIsbn, isIsbnShaped, MAX_COPIES_PER_ISBN, MAX_ISBNS, toIsbn13 } from '@/lib/isbn';

export const maxDuration = 60;
const options = { allowedRoles: ['super_admin', 'librarian'] as ('super_admin' | 'librarian')[] };
const inputSchema = z.union([
  z.object({ retryJobId: z.string().uuid() }),
  z.object({ isbns: z.array(z.string().transform(cleanIsbn).refine(isIsbnShaped, { error: ({ input }) => `Use complete ISBN-10 or ISBN-13 values. Check "${String(input).slice(0, 40)}".` })).min(1).max(MAX_ISBNS), requestId: z.string().uuid().optional(), addToExisting: z.boolean().default(true) }),
]);

export const GET = withAuthApi(async (_request, { supabase }) => {
  const { data, error } = await supabase.from('catalog_import_jobs').select('id,label,created_at').order('created_at', { ascending: false }).limit(20);
  if (error) throw new Error(error.message);
  const jobs = await Promise.all((data || []).map(async job => {
    const result = await supabase.from('catalog_import_items').select('id,isbn,book_id,status,metadata_status,cover_status,attempts,error,title,next_attempt_at').eq('job_id', job.id).order('created_at').limit(500);
    if (result.error) throw new Error(result.error.message);
    return { ...job, items: result.data || [] };
  }));
  return NextResponse.json({ jobs });
}, options);

const PAGE_SIZE = 1000;

/** Saved ISBNs by their ISBN-13, in the spelling the catalog uses. */
async function catalogIsbns(supabase: SupabaseClient) {
  const saved = new Map<string, string>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase.from('books').select('isbn').not('isbn', 'is', null).order('id').range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const { isbn } of data ?? []) saved.set(toIsbn13(isbn), cleanIsbn(isbn));
    if ((data ?? []).length < PAGE_SIZE) return saved;
  }
}

export const POST = withAuthApi(async (request, { user, profile, supabase }) => {
  if (profile.status?.toUpperCase() !== 'ACTIVE') return NextResponse.json({ error: 'Active staff access required.' }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch { return NextResponse.json({ error: 'Invalid import request.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid import request.' }, { status: 400 });
  const client = createAdminClient();
  const body = parsed.data;
  if ('retryJobId' in body) {
    const { error } = await client.from('catalog_import_items').update({ status: 'queued', attempts: 0, error: null, lease: null, lease_until: null, next_attempt_at: new Date().toISOString() }).eq('job_id', body.retryJobId).in('status', ['review', 'failed']);
    if (error) throw new Error(error.message);
    await logAuditActivity(user.id, 'system', null, 'isbn_import_retried', 'Retried the unfinished items of an ISBN import', { jobId: body.retryJobId });
    scheduleCatalogImport();
    return NextResponse.json({ jobId: body.retryJobId });
  }
  const quantities = new Map<string, number>();
  const saved = await catalogIsbns(supabase);
  // The same ISBN may be listed in its 10 and 13 digit forms, or saved in the other one.
  const spelling = new Map(saved);
  for (const entry of body.isbns) {
    const isbn = spelling.get(toIsbn13(entry)) ?? entry;
    spelling.set(toIsbn13(entry), isbn);
    quantities.set(isbn, (quantities.get(isbn) || 0) + 1);
  }
  if ([...quantities.values()].some(n => n > MAX_COPIES_PER_ISBN)) return NextResponse.json({ error: 'Maximum 50 copies per ISBN in one job.' }, { status: 400 });
  const skipped: string[] = [];
  if (!body.addToExisting) {
    for (const isbn of [...quantities.keys()]) if (saved.has(toIsbn13(isbn)) && quantities.delete(isbn)) skipped.push(isbn);
    if (!quantities.size) return NextResponse.json({ jobId: null, skipped });
  }
  const copies = [...quantities.values()].reduce((sum, n) => sum + n, 0);
  const jobId = body.requestId || crypto.randomUUID();
  const { error } = await client.rpc('catalog_import_enqueue', { p_job: jobId, p_actor: user.id, p_label: `ISBN import (${copies} ${copies === 1 ? 'copy' : 'copies'})`, p_items: [...quantities].map(([isbn, requested_copies]) => ({ isbn, requested_copies, mode: 'create' })) });
  if (error) throw new Error(error.message);
  await logAuditActivity(user.id, 'system', null, 'isbn_import_started', `Started an ISBN import of ${copies} copies`, { jobId, isbns: [...quantities.keys()], ...(skipped.length ? { skipped } : {}) });
  scheduleCatalogImport();
  return NextResponse.json({ jobId, skipped }, { status: 201 });
}, options);
