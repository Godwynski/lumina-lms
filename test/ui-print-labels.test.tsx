import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient, typeIntoInput } from './helpers/render';

const getLabelsForSelection = vi.hoisted(() => vi.fn());
const toDataURL = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/catalog', () => ({ getLabelsForSelection }));
vi.mock('qrcode', () => ({ default: { toDataURL } }));

import { PrintLabelsByAccession } from '@/components/inventory/PrintLabelsByAccession';

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });
async function find(selection: string) {
  const { container } = await renderClient(<PrintLabelsByAccession />);
  const field = container.querySelector('textarea')!;
  const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(submit).toBeDisabled();
  await typeIntoInput(field, selection);
  await clickElement(submit);
  await settle();
  return { container, field };
}

beforeEach(() => {
  getLabelsForSelection.mockReset();
  toDataURL.mockReset().mockResolvedValue('data:image/png;base64,QR');
});
afterEach(() => { cleanupClients(); vi.restoreAllMocks(); });

it('finds a range and prints each label with its own title', async () => {
  getLabelsForSelection.mockResolvedValue({ success: true, labels: [
    { qrString: 'QR-1', accessionNumber: '4622', title: 'Clean Code' }, { qrString: 'QR-2', accessionNumber: '4623', title: 'Atlas' }],
    missing: { count: 1, examples: ['79'] },
  });
  const { container, field } = await find('4622-4623, 79, 4622');
  expect(getLabelsForSelection).toHaveBeenCalledWith('4622-4623, 79, 4622');
  expect(container.querySelector('[role="status"]')).toHaveTextContent('2 copies found.');
  expect(container).toHaveTextContent('Not found or unavailable: 79');
  expect(container.querySelector('button[type="submit"]')).toHaveTextContent('Preview labels');
  expect(container.querySelector('ul')).toHaveTextContent('Clean Code');
  expect(container.querySelector('ul')).toHaveTextContent('4623');
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    const sheet = document.querySelector('[data-qr-print-sheet]')!;
    for (const text of ['Clean Code', 'Atlas', '4622', '4623']) expect(sheet).toHaveTextContent(text);
    expect(sheet.querySelectorAll('img')).toHaveLength(2);
  });
  const printButton = container.querySelector('[role="status"] button');
  await clickElement(printButton);
  await settle();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(print).toHaveBeenCalledOnce();
  expect(printButton).toBeDisabled();
  await act(async () => window.dispatchEvent(new Event('afterprint')));
  expect(document.querySelector('[data-qr-print-sheet]')).toBeNull();
  expect(printButton).toBeEnabled();
  await clickElement(printButton);
  await settle();
  expect(print).toHaveBeenCalledTimes(2);
  await act(async () => window.dispatchEvent(new Event('afterprint')));

  // A changed range must not leave the old labels ready to print.
  await typeIntoInput(field, '5000');
  expect(container.querySelector('[role="status"]')).toBeNull();
});

it('keeps the native print dialog closed on a failed QR and lets staff retry', async () => {
  toDataURL.mockRejectedValueOnce(new Error('cannot generate QR'));
  const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  getLabelsForSelection.mockResolvedValue({ success: true, labels: [{ qrString: 'QR-7', accessionNumber: '7', title: 'Atlas' }] });
  const { container } = await find('7');
  const printButton = container.querySelector('[role="status"] button');
  await clickElement(printButton);
  await settle();
  expect(print).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')).toHaveTextContent('Could not prepare the QR labels');
  expect(printButton).toBeEnabled();
  await clickElement(printButton);
  await settle();
  expect(print).toHaveBeenCalledOnce();
  expect(container.querySelector('[role="alert"]')).toBeNull();
  await act(async () => window.dispatchEvent(new Event('afterprint')));
});

it('uses one number alone, and says when nothing was found', async () => {
  getLabelsForSelection.mockResolvedValue({ success: true, labels: [] });
  const { container } = await find('7');
  expect(getLabelsForSelection).toHaveBeenCalledWith('7');
  expect(container).toHaveTextContent('No copies match this selection.');
  expect(container.querySelectorAll('button')).toHaveLength(1);
});

it('shows why a range was refused, and a failed request', async () => {
  getLabelsForSelection.mockResolvedValueOnce({ success: false, error: 'That selection has more than 200 copies.' });
  const { container } = await find('1-9999');
  expect(container.querySelector('[role="alert"]')).toHaveTextContent('more than 200');
  getLabelsForSelection.mockRejectedValueOnce(new Error('offline'));
  await clickElement(container.querySelector('button[type="submit"]'));
  await settle();
  expect(container.querySelector('[role="alert"]')).toHaveTextContent('Could not load the labels.');
});
