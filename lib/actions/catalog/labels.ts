'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { MAX_LABELS } from '@/lib/catalog-import';
import { isUuid } from '@/lib/identifiers';
import { assertStaffCatalogAccess } from './auth';

type LabelCopy = { qr_string: string; accession_number: string; books: { title: string } | null };

function labelCopies(supabase: SupabaseClient) {
  return supabase
    .from('book_copies')
    .select('qr_string, accession_number, books(title)')
    .not('status', 'in', '(SOLD,DONATED_OUT,LOST)');
}

const toLabel = ({ qr_string, accession_number, books }: LabelCopy) => ({
  qrString: qr_string, accessionNumber: accession_number, title: books?.title ?? '',
});

/** Labels for the copies an import just made. */
export async function getLabelsForCopies(copyIds: string[]) {
  const supabase = await assertStaffCatalogAccess();
  if (!Array.isArray(copyIds) || !copyIds.length || copyIds.length > MAX_LABELS || !copyIds.every((id) => typeof id === 'string' && isUuid(id))) {
    return { success: false as const, error: 'Could not identify the imported copies.' };
  }
  const { data, error } = await labelCopies(supabase).in('id', copyIds).order('accession_sort').order('accession_number');
  if (error) return { success: false as const, error: 'Could not load the labels.' };
  return { success: true as const, labels: (data as unknown as LabelCopy[]).map(toLabel) };
}

/** withLetters: a typed register range, which also takes copies with a letter after the number (6368a). */
type AccessionSpan = { first: number; last: number; automatic: boolean; withLetters: boolean };

/**
 * A register number with letters, such as F-1203 or 7504A, typed on its own. Only numbers can
 * form a range. "ACC-" stays reserved for the system's numbers, so "3-ACC-4" is still a mistake.
 */
const isLetteredAccession = (entry: string) =>
  /^[A-Za-z0-9-]{1,20}$/.test(entry) && /[A-Za-z]/.test(entry) && !/acc-/i.test(entry);

function parseLabelSelection(selection: string): { spans: AccessionSpan[]; lettered: string[] } | null {
  if (typeof selection !== 'string' || selection.length > 8000) return null;
  const entries = selection.trim().split(/\s*[,;]\s*|\s*\n\s*/);

  const spans: AccessionSpan[] = [];
  const lettered = new Map<string, string>();
  for (const entry of entries) {
    const match = /^(ACC-)?(\d{1,12})(?:\s*[-–]\s*(ACC-)?(\d{1,12}))?$/i.exec(entry);
    if (!match) {
      if (!isLetteredAccession(entry)) return null;
      lettered.set(entry.toUpperCase(), entry);
      continue;
    }
    if (!match[1] && match[3]) return null;
    const first = Number(match[2]);
    const last = Number(match[4] ?? match[2]);
    if (last < first) return null;
    spans.push({ first, last, automatic: Boolean(match[1]), withLetters: !match[1] && match[4] !== undefined });
  }

  return { spans: mergeSpans(spans, true), lettered: [...lettered.values()] };
}

/**
 * Joins touching or overlapping spans of one series. With byLetters, spans that take lettered
 * copies stay apart from exact ones (what to query); without it, they join (what was requested).
 */
function mergeSpans(spans: AccessionSpan[], byLetters = false) {
  const group = (span: AccessionSpan) => Number(span.automatic) * 2 + Number(byLetters && span.withLetters);
  const merged: AccessionSpan[] = [];
  for (const span of [...spans].sort((a, b) => group(a) - group(b) || a.first - b.first)) {
    const previous = merged.at(-1);
    if (previous && group(previous) === group(span) && span.first <= previous.last + 1) previous.last = Math.max(previous.last, span.last);
    else merged.push({ ...span });
  }
  return merged;
}

export async function getLabelsForSelection(selection: string) {
  const supabase = await assertStaffCatalogAccess();
  const parsed = parseLabelSelection(selection);
  if (!parsed) {
    return { success: false as const, error: 'Enter accession numbers or ascending ranges, for example 3, 250-260, 79, F-1203 or ACC-00250–ACC-00260.' };
  }
  const { spans, lettered } = parsed;
  if (spans.length + lettered.length > MAX_LABELS) {
    return { success: false as const, error: `Use at most ${MAX_LABELS} individual numbers or separate ranges per selection.` };
  }

  const copies: LabelCopy[] = [];
  // Keep the encoded filters short enough for the database HTTP endpoint.
  const rangesPerRequest = 20;
  // Lettered numbers hold only letters, digits and "-", so they are safe in the filter; matched in any letter case.
  const filtersAll = [
    ...spans.map(({ first, last, automatic, withLetters }) => {
      const series = automatic ? 'imatch.^ACC-[0-9]+$' : withLetters ? 'match.^[0-9]+[A-Za-z]*$' : 'match.^[0-9]+$';
      return `and(accession_sort.gte.${first},accession_sort.lte.${last},accession_number.${series})`;
    }),
    ...lettered.map((accession) => `accession_number.ilike.${accession}`),
  ];
  for (let start = 0; start < filtersAll.length; start += rangesPerRequest) {
    const filters = filtersAll.slice(start, start + rangesPerRequest);
    const { data, error } = await labelCopies(supabase).or(filters.join(','))
      .order('accession_sort').order('accession_number').limit(MAX_LABELS + 1 - copies.length);
    if (error) return { success: false as const, error: 'Could not load the labels.' };
    // A copy can match a range and a single (6360-6370 and 6368a); print it once.
    const seen = new Set(copies.map(({ qr_string }) => qr_string));
    copies.push(...(data as unknown as LabelCopy[]).filter(({ qr_string }) => !seen.has(qr_string) && seen.add(qr_string)));
    if (copies.length > MAX_LABELS) {
      return { success: false as const, error: `This selection has more than ${MAX_LABELS} labels. Remove some accession numbers or use smaller ranges.` };
    }
  }

  const accessionKey = (number: number, automatic: boolean) => automatic ? `ACC-${number}` : String(number);
  const found = new Set(copies.filter(({ accession_number }) => /^(ACC-)?\d+$/i.test(accession_number)).map(({ accession_number }) => accessionKey(
    Number(accession_number.replace(/^ACC-/i, '')), /^ACC-/i.test(accession_number),
  )));
  const foundLettered = new Set(copies.map(({ accession_number }) => accession_number.toUpperCase()));
  const missingLettered = lettered.filter((accession) => !foundLettered.has(accession.toUpperCase()));
  // Two spans of the same series can overlap when only one takes lettered copies (5 and 1-10).
  const requested = mergeSpans(spans).reduce((count, { first, last }) => count + last - first + 1, 0);
  const examples: string[] = missingLettered.slice(0, 8);
  for (const { first, last, automatic } of mergeSpans(spans)) {
    for (let number = first; number <= last && examples.length < 8; number++) {
      if (!found.has(accessionKey(number, automatic))) {
        examples.push(automatic ? `ACC-${String(number).padStart(5, '0')}` : String(number));
      }
    }
  }
  return { success: true as const, labels: copies.map(toLabel), missing: { count: requested - found.size + missingLettered.length, examples } };
}
