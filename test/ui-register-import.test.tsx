import { act } from 'react';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockRegisterRows, mockRegisterSheets, MOCK_MAIN_HEADERS } from '@/lib/demo/register';
import { parseRegisterWorkbook, registerTitleKey, type RegisterParse } from '@/lib/register-import';
import { cleanupClients, clickElement, renderClient } from './helpers/render';

const actions = vi.hoisted(() => ({ getSavedRegisterCopies: vi.fn(), importRegisterBatch: vi.fn() }));
const writeFile = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/catalog', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('xlsx', async (original) => ({ ...(await original<typeof XLSX>()), writeFile }));

import { RegisterImport } from '@/components/inventory/RegisterImport';

function read(sheets: { name: string; rows: (string | number)[][] }[]): RegisterParse {
  const book = XLSX.utils.book_new();
  for (const { name, rows } of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return parseRegisterWorkbook(XLSX, book)!;
}

const flushPromises = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });
const onBusyChange = vi.fn();
const onSaved = vi.fn();
const problems = read(mockRegisterSheets(12));
const large = read([{ name: 'S', rows: [MOCK_MAIN_HEADERS, ...mockRegisterRows(500)] }]);
const render = async (register: RegisterParse) => {
  const { container } = await renderClient(<RegisterImport fileName="mock.xlsx" register={register} onBusyChange={onBusyChange} onSaved={onSaved} />);
  await flushPromises();
  return container;
};
const button = (root: ParentNode, text: string) => Array.from(root.querySelectorAll('button')).find((item) => item.textContent?.startsWith(text));
const stat = (root: ParentNode, label: string) => Array.from(root.querySelectorAll('dt')).find((item) => item.textContent === label)?.nextElementSibling?.textContent;

beforeEach(() => {
  vi.resetAllMocks();
  actions.getSavedRegisterCopies.mockResolvedValue([]);
  actions.importRegisterBatch.mockImplementation(async ({ titles }: { titles: { copies: unknown[] }[] }) => ({
    success: true, data: { titles: titles.length, copies: titles.flatMap(({ copies }) => copies).length, skipped: 0 },
  }));
});
afterEach(cleanupClients);

describe('RegisterImport', () => {
  it('summarises the file before saving: sheets, counts and reasons', async () => {
    const root = await render(problems);
    expect(root).toHaveTextContent('Base inventory (42 rows), New titles (2 rows)');
    expect(root).toHaveTextContent('Skipped, no accession column: Notes');
    expect(stat(root, 'Will not import')).toBe('7');
    expect(stat(root, 'Copies to save')).toBe('37');
    expect(root).toHaveTextContent('Accession number is repeated in this file2 rows, not imported');
    expect(root).toHaveTextContent('No author1 row, flagged');
    expect(actions.importRegisterBatch).not.toHaveBeenCalled();
  });

  it('holds back flagged rows only when asked', async () => {
    const root = await render(problems);
    await clickElement(root.querySelector('input[type="checkbox"]'));
    expect(Number(stat(root, 'Copies to save'))).toBeLessThan(37);
    await clickElement(button(root, 'Import'));
    await flushPromises();
    const sent = JSON.stringify(actions.importRegisterBatch.mock.calls);
    expect(sent).not.toContain('"90005"');
    expect(sent).toContain('"90001"');
  });

  it('leaves out saved copies, blocks numbers used by another title and downloads the rows to review', async () => {
    const sea = problems.titles.find(({ book }) => book.title === 'Sea Charts')!.book;
    actions.getSavedRegisterCopies.mockResolvedValue([
      { accession_number: '90001', title: sea.title, titleKey: registerTitleKey(sea) },
      { accession_number: '95001', title: 'Other book', titleKey: 'x' },
    ]);
    const root = await render(problems);
    expect(stat(root, 'Already saved')).toBe('1');
    expect(stat(root, 'Will not import')).toBe('8');
    expect(stat(root, 'Copies to save')).toBe('35');
    await clickElement(button(root, 'Download needs review'));
    await flushPromises();
    const [workbook, name] = writeFile.mock.calls[0] as [XLSX.WorkBook, string];
    expect(name).toBe('register_needs_review.xlsx');
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(workbook.Sheets['Needs review']);
    expect(rows.some((row) => row.Reason === 'Accession number is already used by "Other book"')).toBe(true);
    expect(rows.some((row) => row.Reason?.startsWith('No author'))).toBe(true);
  });

  it('saves in batches with progress, and stops at the first failure with a way to continue', async () => {
    const root = await render(large);
    actions.importRegisterBatch
      .mockResolvedValueOnce({ success: true, data: { titles: 200, copies: 400, skipped: 0 } })
      .mockResolvedValueOnce({ success: false, error: 'Batch 2 could not be saved. Nothing in this batch was saved.' });
    await clickElement(button(root, 'Import 1,000 copies'));
    await flushPromises();
    expect(actions.importRegisterBatch).toHaveBeenCalledTimes(2);
    expect(actions.importRegisterBatch.mock.calls[0][0]).toMatchObject({ fileName: 'mock.xlsx', batch: 1, batches: 3 });
    expect(actions.importRegisterBatch.mock.calls[0][0].titles[0].copies[0]).toEqual({
      accession_number: '1', section: 'Reference', location: '1-A', call_number: '004.6', author_number: 'S0m' });
    expect(root.querySelector('[role="alert"]')).toHaveTextContent('Batch 2 could not be saved');
    expect(root).toHaveTextContent('Batch 1 of 3: 200 titles and 400 copies saved.');
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
    expect(actions.getSavedRegisterCopies).toHaveBeenCalledTimes(2);

    await clickElement(button(root, 'Import'));
    await flushPromises();
    expect(root).toHaveTextContent('Import finished.');
    expect(button(root, 'Import')).toBeUndefined();
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('stops when the connection drops', async () => {
    const root = await render(large);
    actions.importRegisterBatch.mockRejectedValueOnce(new Error(''));
    await clickElement(button(root, 'Import'));
    await flushPromises();
    expect(root.querySelector('[role="alert"]')).toHaveTextContent('The connection failed. Earlier batches are saved.');
  });

  it('cannot import until saved numbers are known, and can retry the check', async () => {
    actions.getSavedRegisterCopies.mockRejectedValueOnce(new Error('offline'));
    const root = await render(problems);
    expect(root.querySelector('[role="alert"]')).toHaveTextContent('Could not check');
    expect(button(root, 'Import')).toBeUndefined();
    await clickElement(button(root, 'Try again'));
    await flushPromises();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(button(root, 'Import')).toBeEnabled();
  });

  it('says so when everything is already saved', async () => {
    actions.getSavedRegisterCopies.mockResolvedValue(large.titles.flatMap(({ book, copies }) => copies.map(({ accession_number }) =>
      ({ accession_number, title: book.title, titleKey: registerTitleKey(book) }))));
    const root = await render(large);
    expect(button(root, 'Nothing new to import')).toBeDisabled();
    await act(async () => {});
    expect(actions.importRegisterBatch).not.toHaveBeenCalled();
  });
});
