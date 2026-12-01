import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient, typeIntoInput } from './helpers/render';

const getLabelsByAccession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/catalog', () => ({ getLabelsByAccession }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,QR') } }));

import { PrintLabelsByAccession } from '@/components/inventory/PrintLabelsByAccession';

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });
async function find(first: string, last = '') {
  const { container } = await renderClient(<PrintLabelsByAccession />);
  const [from, to] = Array.from(container.querySelectorAll('input'));
  const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(submit).toBeDisabled();
  await typeIntoInput(from, first);
  if (last) await typeIntoInput(to, last);
  await clickElement(submit);
  await settle();
  return { container, from };
}

beforeEach(() => { getLabelsByAccession.mockReset(); });
afterEach(cleanupClients);

it('finds a range and prints each label with its own title', async () => {
  getLabelsByAccession.mockResolvedValue({ success: true, labels: [
    { qrString: 'QR-1', accessionNumber: '4622', title: 'Clean Code' }, { qrString: 'QR-2', accessionNumber: '4623', title: 'Atlas' }] });
  const { container, from } = await find('4622', '4623');
  expect(getLabelsByAccession).toHaveBeenCalledWith('4622', '4623');
  expect(container.querySelector('[role="status"]')).toHaveTextContent('2 copies found.');
  await clickElement(container.querySelector('[role="status"] button'));
  await settle();
  const sheet = document.querySelector('[role="dialog"]')!;
  for (const text of ['Clean Code', 'Atlas', '4622', '4623']) expect(sheet).toHaveTextContent(text);

  // A changed range must not leave the old labels ready to print.
  await typeIntoInput(from, '5000');
  expect(container.querySelector('[role="status"]')).toBeNull();
});

it('uses one number alone, and says when nothing was found', async () => {
  getLabelsByAccession.mockResolvedValue({ success: true, labels: [] });
  const { container } = await find('7');
  expect(getLabelsByAccession).toHaveBeenCalledWith('7', '7');
  expect(container).toHaveTextContent('No copies in that range.');
  expect(container.querySelectorAll('button')).toHaveLength(1);
});

it('shows why a range was refused, and a failed request', async () => {
  getLabelsByAccession.mockResolvedValueOnce({ success: false, error: 'That range has more than 200 copies.' });
  const { container } = await find('1', '9999');
  expect(container.querySelector('[role="alert"]')).toHaveTextContent('more than 200');
  getLabelsByAccession.mockRejectedValueOnce(new Error('offline'));
  await clickElement(container.querySelector('button[type="submit"]'));
  await settle();
  expect(container.querySelector('[role="alert"]')).toHaveTextContent('Could not load the labels.');
});
