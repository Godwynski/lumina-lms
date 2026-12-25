import { act, useState } from 'react';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, pressKey, renderClient, selectOption, typeIntoInput } from './helpers/render';

const actions = vi.hoisted(() => ({
  batchImportBooks: vi.fn(), previewBatchImport: vi.fn(), getSavedRegisterCopies: vi.fn(), importRegisterBatch: vi.fn(),
  getLabelsForCopies: vi.fn(), getLabelsForSelection: vi.fn(), getBooksForExport: vi.fn(), getCopyRecordsForExport: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
const task = vi.hoisted(() => ({ isISBNProcessing: false, isbnProgress: { current: 0, total: 0, currentIsbn: '' }, isbnLogs: [], startISBNLookup: vi.fn(), refreshJobs: vi.fn(), clearTask: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => actions);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/providers/BatchTaskProvider', () => ({ useBatchTask: () => task }));

import { BatchOperationsDialog } from '@/components/inventory/BatchOperationsDialog';

const settle = (ms = 20) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const onOpenChange = vi.fn();
const onCatalogChange = vi.fn();
const onReport = vi.fn();
const text = () => document.body;
const tabs = () => Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
const tab = (label: string) => tabs().find((item) => item.textContent?.trim() === label);
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === label && item.getAttribute('role') !== 'tab');
const exportChoice = (value: string) => document.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
/** Moves to an Import/Export tab, the typed ISBN list, or the QR labels export choice. */
async function go(label: string) {
  if (tab(label)) return pressKey(tab(label), 'Enter'); // Radix tabs switch on keyboard or mouse down, not click
  if (label === 'Type ISBNs') return clickElement(button('Type a list of ISBNs instead'));
  if (label === 'QR labels') return clickElement(exportChoice('labels'));
  throw new Error(`No place called ${label}`);
}
const stat = (label: string) => Array.from(document.querySelectorAll('dt')).find((item) => item.textContent === label)?.nextElementSibling?.textContent;

async function open(...path: string[]) {
  await renderClient(<BatchOperationsDialog open onOpenChange={onOpenChange} filters={{ query: 'x', status: 'ACTIVE' }} filterSummary="Status: Visible" onReport={onReport} onCatalogChange={onCatalogChange} />);
  // The import form loads on demand.
  await vi.waitFor(async () => { await settle(0); expect(document.querySelector('input[aria-label^="Choose JSON"]')).not.toBeNull(); });
  for (const label of path) await go(label);
  await settle();
}
async function choose(selector: string, files: File[]) {
  const input = document.querySelector(selector)!;
  await act(async () => {
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle(80);
}
const sheet = (csv: string, name = 'books.csv') => choose('input[aria-label^="Choose JSON"]', [new File([csv], name, { type: 'text/csv' })]);
const readBlob = (blob: Blob) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob); });

let downloads: { name: string; blob: Blob }[];
beforeEach(() => {
  vi.resetAllMocks();
  task.isISBNProcessing = false;
  downloads = [];
  let last: Blob;
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (blob: Blob) => { last = blob; return 'blob:x'; }, revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ name: this.download, blob: last }); });
});
afterEach(() => { cleanupClients(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Batch Operations window', () => {
  it('offers only Import and Export, with typed ISBNs inside Import and QR labels inside Export', async () => {
    await open();
    expect(tabs().map((item) => [item.textContent, item.getAttribute('aria-selected')])).toEqual([['Import', 'true'], ['Export', 'false']]);
    expect(document.querySelector('[aria-label^="What to"]')).toBeNull();
    expect(document.querySelector('input[aria-label^="Choose JSON"]')).toBeVisible();
    expect(document.querySelector('#inventory-isbns')).not.toBeVisible();
    expect(text()).not.toHaveTextContent(/Covers|Upload cover/);
    await go('Type ISBNs');
    expect(document.querySelector('#inventory-isbns')).toBeVisible();
    expect(document.querySelector('input[aria-label^="Choose JSON"]')).not.toBeVisible();
    await clickElement(button('Upload a file instead'));
    expect(document.querySelector('input[aria-label^="Choose JSON"]')).toBeVisible();

    await go('Export');
    expect(tabs().map((item) => item.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(document.querySelector('[aria-label="Export options"]')).toBeVisible();
    expect(document.querySelector('[aria-label="Print labels"]')).toBeNull();
    await go('QR labels');
    expect(document.querySelector('[aria-label="Print labels"]')).toBeVisible();
    expect(Array.from(document.querySelectorAll('button')).some((item) => /^Download/.test(item.textContent ?? ''))).toBe(false);
    expect(text()).not.toHaveTextContent('Inventory filters apply only to the book list.');
  });

  it('leaves room around both tabs for the focus outline of their fields, and wraps a long button on a 280px phone', async () => {
    await open();
    const panels = [...document.querySelectorAll('[role="tabpanel"]')];
    expect(panels).toHaveLength(2);
    for (const panel of panels) expect(panel).toHaveClass('overflow-y-auto', '-mx-2', 'px-2', '-my-1', 'py-1');
    expect(button('Download title list template')).toHaveClass('h-auto', 'min-h-11', 'max-w-full', 'whitespace-normal');
  });

  it('keeps typed ISBNs and the export choice while switching tabs', async () => {
    await open('Type ISBNs');
    await typeIntoInput(document.querySelector<HTMLTextAreaElement>('#inventory-isbns'), '9780132350884');
    await go('Export');
    await go('QR labels');
    await go('Import');
    expect(document.querySelector('#inventory-isbns')).toBeVisible();
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350884');
    await go('Export');
    expect(exportChoice('labels')).toBeChecked();
  });

  it('cannot be closed while something is saving', async () => {
    let finish!: (value: unknown) => void;
    actions.previewBatchImport.mockResolvedValue([{ row: 2, title: 'T', author: 'A', isbn: '', outcome: 'new', copies: 1, reason: 'New title' }]);
    actions.batchImportBooks.mockReturnValue(new Promise((done) => { finish = done; }));
    await open();
    await sheet('Title,Author\nT,A\n');
    await clickElement(button('Import 1 new title and 1 copy'));
    await pressKey(document.querySelector('[role="dialog"]'), 'Escape');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Still saving'));
    await act(async () => finish({ success: true, imported: 1, copiesAdded: 1, duplicates: 0, rows: [], logs: [] }));
    await pressKey(document.querySelector('[role="dialog"]'), 'Escape');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('returns staff to Inventory search when they do not have an accession number', async () => {
    function Inventory() {
      const [isOpen, setOpen] = useState(true);
      return <>
        <input aria-label="Search inventory" />
        <BatchOperationsDialog open={isOpen} onOpenChange={setOpen} filters={{}} filterSummary="" onReport={onReport} onCatalogChange={onCatalogChange} />
      </>;
    }
    await renderClient(<Inventory />);
    await go('Export');
    await go('QR labels');
    await clickElement(button('Find a book in Inventory'));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[aria-label="Search inventory"]')).toHaveFocus();
  });
});

describe('Import file', () => {
  it('reviews JSON accession rows before saving and keeps accession strings intact', async () => {
    actions.getSavedRegisterCopies.mockResolvedValue([]);
    actions.importRegisterBatch.mockResolvedValue({ success: true, data: { titles: 1, copies: 1 } });
    await open();
    const rows = [{ title: 'Library Maps', author: 'A. Reyes', accession_number: '0007a' }];
    await choose('input[aria-label^="Choose JSON"]', [new File([JSON.stringify(rows)], 'register.json')]);
    expect(document.querySelector('[aria-label="Register import"]')).toBeInTheDocument();
    expect(actions.importRegisterBatch).not.toHaveBeenCalled();
    const submit = Array.from(document.querySelectorAll('button')).find((item) => /^Import 1 copy/i.test(item.textContent?.trim() ?? ''));
    expect(submit).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal');
    await clickElement(submit);
    expect(actions.importRegisterBatch).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'register.json',
      titles: [expect.objectContaining({ copies: [expect.objectContaining({ accession_number: '0007a' })] })],
    }));
  });

  it('keeps ordinary JSON title lists on the title-list path and rejects malformed rows', async () => {
    actions.previewBatchImport.mockResolvedValue([]);
    await open();
    const json = (content: string) => choose('input[aria-label^="Choose JSON"]', [new File([content], 'titles.json')]);
    await json('[{"title":"Library Maps","author":"A. Reyes"}]');
    expect(actions.previewBatchImport).toHaveBeenCalledWith([expect.objectContaining({ title: 'Library Maps' })], expect.anything());
    expect(actions.getSavedRegisterCopies).not.toHaveBeenCalled();
    await json('[null, 42]');
    expect(document.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent(/^titles\.json: .*JSON rows must be objects/);
    expect(document.body).toHaveTextContent('Choose an Excel, CSV or JSON file');
  });

  const csv = 'Title,Author,ISBN,Copies,Remarks\nNew,A,,2,x\nOld,B,,1,\n,C,,1,\nChanged,D,123,90,\n';
  const outcomes = [
    { row: 2, title: 'New', author: 'A', isbn: '', outcome: 'new', copies: 2, reason: 'New title' },
    { row: 3, title: 'Old', author: 'B', isbn: '', outcome: 'skipped', copies: 0, reason: 'Already in the catalog' },
    { row: 5, title: 'Changed', author: 'D', isbn: '', outcome: 'new', copies: 50, reason: 'New title' },
  ];

  it('shows what will happen to every row before anything is saved', async () => {
    actions.previewBatchImport.mockResolvedValue(outcomes);
    await open();
    await sheet(csv);
    expect([stat('New titles'), stat('Copies to add'), stat('Already there'), stat('Cannot import')]).toEqual(['2', '52', '1', '1']);
    for (const line of ['Row 4: No title', 'Row 5: Changed: Copies is 90; the limit is 50 per row; ISBN "123" is not 10 or 13 digits', 'Row 3: Old. Already in the catalog', 'Not used: Remarks.']) expect(text()).toHaveTextContent(line);
    expect(actions.batchImportBooks).not.toHaveBeenCalled();
  });

  it('gives back the rows that were not imported as a file', async () => {
    const copyIds = ['11111111-1111-4111-8111-111111111111'];
    actions.previewBatchImport.mockResolvedValue(outcomes);
    actions.batchImportBooks.mockResolvedValue({ success: true, imported: 2, copiesAdded: 52, duplicates: 1, rows: outcomes, logs: [], accessions: { first: 'ACC-1', last: 'ACC-52', copyIds } });
    await open();
    await sheet(csv);
    // A big count makes this label long, so it wraps instead of running past the button.
    expect(button('Import 2 new titles and 52 copies')).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal');
    expect(button('Import 2 new titles and 52 copies')).not.toHaveClass('whitespace-nowrap');
    await clickElement(button('Import 2 new titles and 52 copies'));
    await settle();
    expect(actions.batchImportBooks.mock.calls[0][0]).toHaveLength(3);
    expect(onCatalogChange).toHaveBeenCalledOnce();
    expect(stat('Not imported')).toBe('2');
    expect(button('Download 2 rows not imported')).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal');
    await clickElement(button('Download 2 rows not imported'));
    expect(downloads[0].name).toBe('rows_not_imported.csv');
    expect((await readBlob(downloads[0].blob)).replace('﻿', '').split('\n')).toEqual([
      'Row,Title,Author,ISBN,Reason', '3,Old,B,,Already in the catalog', '4,,C,,No title']);
    actions.getLabelsForCopies.mockResolvedValue({ success: true, labels: [] });
    await clickElement(button('Print QR labels for these copies'));
    await clickElement(button('Preview labels'));
    expect(actions.getLabelsForCopies).toHaveBeenLastCalledWith(copyIds);
    await typeIntoInput(document.querySelector<HTMLTextAreaElement>('#qr-accession-selection'), 'ACC-1-ACC-60');
    actions.getLabelsForSelection.mockResolvedValue({ success: true, labels: [] });
    await clickElement(button('Preview labels'));
    expect(actions.getLabelsForSelection).toHaveBeenLastCalledWith('ACC-1-ACC-60');
  });

  it('says up front that more than 500 rows is too many, and does not offer to import', async () => {
    await open();
    await sheet(`Title,Author\n${Array.from({ length: 501 }, (_, index) => `T${index},A`).join('\n')}\n`);
    expect(document.querySelector('[role="alert"]')).toHaveTextContent('This file has 501 rows; the limit is 500');
    expect(button('Import')).toBeDisabled();
    expect(actions.previewBatchImport).not.toHaveBeenCalled();
  });

  it('cannot be started when nothing is new or the comparison failed', async () => {
    actions.previewBatchImport.mockRejectedValueOnce(new Error('down')).mockResolvedValue([outcomes[1]]);
    await open();
    await sheet('Title,Author\nOld,B\n');
    expect(document.querySelector('[role="alert"]')).toHaveTextContent('Could not compare the file');
    expect(button('Import')).toBeDisabled();
    await clickElement(button('Try again'));
    await settle();
    expect(button('Nothing new to import')).toBeDisabled();
  });

  it('ignores the answer for a file that was replaced', async () => {
    let first!: (value: unknown) => void;
    actions.previewBatchImport.mockReturnValueOnce(new Promise((done) => { first = done; })).mockResolvedValue([outcomes[0]]);
    await open();
    await sheet('Title,Author\nOld,B\n');
    await sheet('Title,Author\nNew,A\n');
    await act(async () => first(Array(9).fill(outcomes[0])));
    expect(stat('New titles')).toBe('1');
  });
});

describe('ISBN list', () => {
  const type = (value: string) => typeIntoInput(document.querySelector<HTMLTextAreaElement>('#inventory-isbns'), value);

  it('sends only valid ISBNs and leaves the rest to be corrected', async () => {
    task.startISBNLookup.mockResolvedValue(true);
    await open('Type ISBNs');
    await type('9780132350884\n9780132350884\n9780132350885');
    expect(text()).toHaveTextContent('Ready: 1 title, 2 copies');
    expect(text()).toHaveTextContent('1 entry will not be sent');
    await clickElement(button('Import 1 title'));
    expect(task.startISBNLookup).toHaveBeenCalledWith(['9780132350884', '9780132350884'], { addToExisting: false });
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350885');
  });

  it('keeps the list when it could not be queued, and can add to existing titles', async () => {
    task.startISBNLookup.mockResolvedValue(false);
    await open('Type ISBNs');
    await type('9780132350884');
    await clickElement(Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).at(-1));
    await clickElement(button('Import 1 title'));
    expect(task.startISBNLookup).toHaveBeenCalledWith(['9780132350884'], { addToExisting: true });
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350884');
  });
});

describe('Export', () => {
  const chooseExport = (kind: string) => clickElement(document.querySelector(`input[type="radio"][value="${kind}"]`));

  it('shows only one download action and reveals formats only for a book list', async () => {
    await open('Export');
    const panel = document.querySelector('[aria-label="Export options"]')!;
    expect(panel.querySelector('input[value="bundle"]')).toBeChecked();
    expect(panel.querySelector('select')).toBeNull();
    expect(panel.querySelectorAll('button')).toHaveLength(1);
    await chooseExport('books');
    expect(panel.querySelector('select')).toHaveValue('excel');
    expect(button('Download book list')).toBeEnabled();
    expect(button('Download catalog with covers')).toBeUndefined();
    await chooseExport('copies');
    expect(panel.querySelector('select')).toBeNull();
    expect(button('Download copy records')).toBeEnabled();
    expect(actions.getBooksForExport).not.toHaveBeenCalled();
    expect(actions.getCopyRecordsForExport).not.toHaveBeenCalled();
  });

  it('bundles catalog rows, copy records and the corresponding cover images', async () => {
    const source = new JSZip();
    source.file('cover-index.json', JSON.stringify({ first: 'book-covers/atlas.png' }));
    source.file('book-covers/atlas.png', 'image');
    const bytes = await source.generateAsync({ type: 'arraybuffer' });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(bytes, { headers: { 'X-Covers-Failed': '1' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Access denied' }), { status: 403 })));
    actions.getBooksForExport.mockResolvedValue([{ id: 'first', title: 'Atlas', is_active: true }]);
    actions.getCopyRecordsForExport.mockResolvedValue('Accession Number\n0042');
    await open('Export');
    await clickElement(button('Download catalog with covers'));
    await settle(120);
    expect(actions.getBooksForExport).toHaveBeenCalledWith({ status: 'ACTIVE' });
    expect(downloads.map(({ name }) => name)).toEqual(['lumina_catalog_with_covers.zip']);
    const blobBytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(downloads[0].blob);
    });
    const archive = await JSZip.loadAsync(blobBytes);
    const workbook = XLSX.read(await archive.file('catalog.xlsx')?.async('arraybuffer'));
    expect(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]])).toEqual([
      expect.objectContaining({ Title: 'Atlas', 'Cover filename': 'book-covers/atlas.png' }),
    ]);
    expect(await archive.file('copy-records.csv')?.async('string')).toContain('0042');
    expect(await archive.file('book-covers/atlas.png')?.async('string')).toBe('image');
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('1 cover'));

    await clickElement(button('Download catalog with covers'));
    await settle();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Access denied'));
    expect(downloads).toHaveLength(1);
  });
  const book = { id: '1', title: 'Noli', author: 'Rizal', is_active: true, categories: null, tags: [] };
  it('passes the Inventory filters and the chosen columns to the report', async () => {
    actions.getBooksForExport.mockResolvedValue([book]);
    await open('Export');
    await chooseExport('books');
    expect(text()).toHaveTextContent('Status: Visible');
    await clickElement(button('Clear'));
    expect(document.querySelector('[role="alert"]')).toHaveTextContent('Choose at least one column.');
    const label = Array.from(document.querySelectorAll('label')).find((item) => item.textContent === 'Title')!;
    await clickElement(label.querySelector('input'));
    await clickElement(button('Preview report'));
    await settle();
    expect(actions.getBooksForExport).toHaveBeenCalledWith({ query: 'x', status: 'ACTIVE' });
    expect(onReport).toHaveBeenCalledWith([{ Title: 'Noli' }], ['Title']);
  });

  it('still writes the headings when no title matches', async () => {
    actions.getBooksForExport.mockResolvedValue([]);
    await open('Export');
    await chooseExport('books');
    await selectOption(document.querySelector('select[aria-label="Book list format"]'), 'csv');
    await clickElement(button('Download book list'));
    await settle();
    expect(await readBlob(downloads[0].blob)).toContain('Title,Author,ISBN');
  });

  it('downloads covers and says how many could not be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('zip', { headers: { 'X-Covers-Failed': '2' } })));
    await open('Export');
    await chooseExport('covers');
    await clickElement(button('Download cover images'));
    await settle();
    expect(downloads[0].name).toBe('lumina_book_covers.zip');
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('2 covers could not be downloaded'));
  });
});
