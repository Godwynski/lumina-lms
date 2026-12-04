import { z } from 'zod';

const manilaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function libraryDate(date = new Date()) {
  return manilaDate.format(date);
}

const copyDateSchema = z.iso.date()
  .refine(date => !date.startsWith('0000-'), 'Enter a valid date.')
  .refine(date => date <= libraryDate(), 'Date cannot be in the future.');
/**
 * Reads an amount the way people write it: "₱250", "PHP 1,500.00", ".50" or "250." become
 * "250", "1500.00", "0.50" and "250". Commas are only dropped when they group thousands,
 * so "1,5" is still refused instead of being read as 15.
 */
export function normalizeMoneyInput(raw: string): string {
  let value = raw.trim().replace(/^(?:₱|php\.?)\s*/i, '').replace(/\s+/g, '');
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(value)) value = value.replace(/,/g, '');
  if (value.startsWith('.')) value = `0${value}`;
  if (/^\d+\.$/.test(value)) value = value.slice(0, -1);
  return value;
}

export const copyMoneySchema = z.string()
  .transform(normalizeMoneyInput)
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount with up to two decimal places.'));

export const copyAcquisitionSchema = z.object({
  method: z.enum(['PURCHASED', 'DONATED']).nullable(),
  acquiredOn: copyDateSchema.nullable(),
  purchasePrice: copyMoneySchema.nullable(),
}).refine(value => value.purchasePrice === null || value.method === 'PURCHASED', {
  path: ['purchasePrice'], message: 'Price per copy only applies to bought copies.',
});

export type CopyAcquisition = z.infer<typeof copyAcquisitionSchema>;

export function hasCopyAcquisition(acquisition?: CopyAcquisition | null): acquisition is CopyAcquisition {
  return Boolean(acquisition && (acquisition.method || acquisition.acquiredOn || acquisition.purchasePrice));
}

export const copyDispositionSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['SOLD', 'DONATED_OUT', 'LOST']),
  occurredOn: copyDateSchema,
  saleAmount: copyMoneySchema.nullish(),
}).refine(value => value.status === 'SOLD' ? value.saleAmount != null : value.saleAmount == null, {
  path: ['saleAmount'], message: 'Enter the amount received for a sold copy only.',
});

export interface CopyLifecycle {
  acquisition_method: CopyAcquisition['method'];
  acquired_on: string | null;
  purchase_price: number | null;
  disposition_on: string | null;
  sale_amount: number | null;
  last_lost_on: string | null;
}
