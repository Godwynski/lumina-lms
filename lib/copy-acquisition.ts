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

export interface CopyAcquisition {
  method: 'PURCHASED' | 'DONATED' | null;
  acquiredOn: string | null;
  purchasePrice: string | null;
}

export function hasCopyAcquisition(acquisition?: CopyAcquisition | null): acquisition is CopyAcquisition {
  return Boolean(acquisition && (acquisition.method || acquisition.acquiredOn || acquisition.purchasePrice));
}

export interface CopyLifecycle {
  acquisition_method: CopyAcquisition['method'];
  acquired_on: string | null;
  purchase_price: number | null;
  disposition_on: string | null;
  sale_amount: number | null;
  last_lost_on: string | null;
}
