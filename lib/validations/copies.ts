import { z } from 'zod';
import { normalizeMoneyInput } from '@/lib/copy-acquisition';
import { libraryDate } from '@/lib/date-range';

const copyDateSchema = z.iso.date()
  .refine(date => !date.startsWith('0000-'), 'Enter a valid date.')
  .refine(date => date <= libraryDate(), 'Date cannot be in the future.');

const copyMoneySchema = z.string()
  .transform(normalizeMoneyInput)
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount with up to two decimal places.'));

export const copyAcquisitionSchema = z.object({
  method: z.enum(['PURCHASED', 'DONATED']).nullable(),
  acquiredOn: copyDateSchema.nullable(),
  purchasePrice: copyMoneySchema.nullable(),
}).refine(value => value.purchasePrice === null || value.method === 'PURCHASED', {
  path: ['purchasePrice'], message: 'Price per copy only applies to bought copies.',
});

export const copyDispositionSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['SOLD', 'DONATED_OUT', 'LOST']),
  occurredOn: copyDateSchema,
  saleAmount: copyMoneySchema.nullish(),
}).refine(value => value.status === 'SOLD' ? value.saleAmount != null : value.saleAmount == null, {
  path: ['saleAmount'], message: 'Enter the amount received for a sold copy only.',
});
