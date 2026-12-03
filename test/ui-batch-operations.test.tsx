import { act, useState } from 'react';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, pressKey, renderClient, selectOption, typeIntoInput } from './helpers/render';

const actions = vi.hoisted(() => ({
  batchImportBooks: vi.fn(), previewBatchImport: vi.fn(), getSavedRegisterCopies: vi.fn(), importRegisterBatch: vi.fn(),
  getLabelsByAccession: vi.fn(), getLabelsForSelection: vi.fn(), getBooksForExport: vi.fn(), getCopyRecordsForExport: vi.fn(),
  getCoverSummary: vi.fn(), matchCoverFiles: vi.fn(), setBookCover: vi.fn(), queueCoverLookup: vi.fn(), getTitlesWithoutCover: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
const upload = vi.hoisted(() => ({ uploadCover: vi.fn() }));
const task = vi.hoisted(() => ({ isISBNProcessing: false, isbnProgress: { current: 0, total: 0, currentIsbn: '' }, isbnLogs: [], startISBNLookup: vi.fn(), refreshJobs: vi.fn(), clearTask: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => actions);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/upload-cover', () => upload);
vi.mock('@/components/providers/BatchTaskProvider', () => ({ useBatchTask: () => task }));

import { BatchOperationsDialog } from '@/components/inventory/BatchOperationsDialog';

const settle = (ms = 20) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const onOpenChange = vi.fn();
const onCatalogChange = vi.fn();
const onReport = vi.fn();
const text = () => document.body;
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((item) => item.textContent?.trim() === label);
const stat = (label: string) => Array.from(document.querySelectorAll('dt')).find((item) => item.textContent === label)?.nextElementSibling?.textContent;
const visible = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] div[hidden]')).length;

async function open(panel?: string) {
  await renderClient(<BatchOperationsDialog open onOpenChange={onOpenChange} filters={{ query: 'x', status: 'ACTIVE' }} filterSummary="Status: Visible" onReport={onReport} onCatalogChange={onCatalogChange} />);
  if (panel) await clickElement(button(panel));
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
  vi.stubGlobal('URL', { ...URL, createObjectURL: (blob: Blob) => { last = blob; return 'blob:x'; }, revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ name: this.download, blob: last }); });
  actions.getCoverSummary.mockResolvedValue({ success: true, data: { titles: 5900, missing: 5898, missingWithIsbn: 0 } });
});
afterEach(() => { cleanupClients(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Batch Operations window', () => {
  it('names every task in full and keeps opened ones while switching', async () => {
    await open();
    expect(Array.from(document.querySelectorAll('[aria-label="Batch tasks"] button')).map((item) => item.textContent)).toEqual(['Import file', 'ISBN list', 'Covers', 'QR labels', 'Export']);
    expect(actions.getCoverSummary).not.toHaveBeenCalled();
    await clickElement(button('ISBN list'));
    await typeIntoInput(document.querySelector<HTMLTextAreaElement>('#inventory-isbns'), '9780132350884');
    await clickElement(button('Export'));
    expect(visible()).toBe(2);
    await clickElement(button('ISBN list'));
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350884');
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
    await clickElement(button('QR labels'));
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
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('JSON rows must be objects'));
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
    await clickElement(button('Import 2 new titles and 52 copies'));
    await settle();
    expect(actions.batchImportBooks.mock.calls[0][0]).toHaveLength(3);
    expect(onCatalogChange).toHaveBeenCalledOnce();
    expect(stat('Not imported')).toBe('2');
    await clickElement(button('Download 2 rows not imported'));
    expect(downloads[0].name).toBe('rows_not_imported.csv');
    expect((await readBlob(downloads[0].blob)).replace('﻿', '').split('\n')).toEqual([
      'Row,Title,Author,ISBN,Reason', '3,Old,B,,Already in the catalog', '4,,C,,No title']);
    actions.getLabelsByAccession.mockResolvedValue({ success: true, labels: [] });
    await clickElement(button('Print QR labels for these copies'));
    await clickElement(button('Preview labels'));
    expect(actions.getLabelsByAccession).toHaveBeenLastCalledWith('ACC-1', 'ACC-52', copyIds);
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
    await open('ISBN list');
    await type('9780132350884\n9780132350884\n9780132350885');
    expect(text()).toHaveTextContent('Ready: 1 title, 2 copies');
    expect(text()).toHaveTextContent('1 entry will not be sent');
    await clickElement(button('Import 1 title'));
    expect(task.startISBNLookup).toHaveBeenCalledWith(['9780132350884', '9780132350884'], { addToExisting: false });
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350885');
  });

  it('keeps the list when it could not be queued, and can add to existing titles', async () => {
    task.startISBNLookup.mockResolvedValue(false);
    await open('ISBN list');
    await type('9780132350884');
    await clickElement(Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).at(-1));
    await clickElement(button('Import 1 title'));
    expect(task.startISBNLookup).toHaveBeenCalledWith(['9780132350884'], { addToExisting: true });
    expect(document.querySelector('#inventory-isbns')).toHaveValue('9780132350884');
  });
});

describe('Covers', () => {
  const photo = (name: string, type = 'image/jpeg') => new File([name], name, { type });
  const title = (bookId: string, hasCover = false) => ({ bookId, title: `Title ${bookId}`, author: 'A', hasCover });
  const pick = (files: File[]) => choose('input[multiple]', files);
  const matches = (...list: unknown[]) => actions.matchCoverFiles.mockResolvedValue({ success: true, data: { matches: list } });
  beforeEach(() => {
    upload.uploadCover.mockImplementation(async (file: File) => `stored/${file.name}`);
    actions.setBookCover.mockResolvedValue({ success: true, data: {} });
  });

  it('matches photos to titles, saves them one by one, and reports each file', async () => {
    matches(title('1'), null, title('3', true), title('1'));
    await open('Covers');
    expect(text()).toHaveTextContent('5,898 of 5,900 titles have no cover.');
    expect(text()).toHaveTextContent('Choose cover images');
    await pick([photo('4622.jpg'), photo('9999.jpg'), photo('5000.jpg'), photo('4623.jpg')]);
    for (const line of ['1 ready to save.', '1 already has a cover.', 'No copy has accession number "9999"', 'Keeps its cover: Title 3', 'Same title as 4622.jpg.']) expect(text()).toHaveTextContent(line);
    await clickElement(button('Save 1 cover'));
    await settle();
    expect(actions.setBookCover.mock.calls).toEqual([[{ bookId: '1', coverUrl: 'stored/4622.jpg', replace: false }]]);
    expect(text()).toHaveTextContent('Saved: Title 1');
    expect(onCatalogChange).toHaveBeenCalledOnce();
    expect(actions.getCoverSummary).toHaveBeenCalledTimes(2);
  });

  it('replaces covers only when asked', async () => {
    matches(title('3', true));
    await open('Covers');
    await pick([photo('5000.jpg')]);
    expect(button('Save 0 covers')).toBeDisabled();
    await clickElement(Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).at(-1));
    await clickElement(button('Save 1 cover'));
    await settle();
    expect(actions.setBookCover).toHaveBeenCalledWith(expect.objectContaining({ replace: true }));
  });

  it('carries on after a failure and tries only the failed file again', async () => {
    matches(title('1'), title('2'));
    upload.uploadCover.mockRejectedValueOnce(new Error('Image is corrupt'));
    await open('Covers');
    await pick([photo('1.jpg'), photo('2.jpg')]);
    await clickElement(button('Save 2 covers'));
    await settle();
    expect(text()).toHaveTextContent('1 saved, 1 failed.');
    expect(text()).toHaveTextContent('Image is corrupt');
    await clickElement(button('Try again (1)'));
    await settle();
    expect(upload.uploadCover).toHaveBeenCalledTimes(3);
    expect(actions.setBookCover.mock.calls.map(([input]) => input.bookId)).toEqual(['2', '1']);
    expect(text()).toHaveTextContent('2 saved.');
  });

  it('limits a selection to 100 and reports a failed match', async () => {
    await open('Covers');
    await pick(Array.from({ length: 101 }, (_, index) => photo(`${index}.jpg`)));
    expect(toast.error).toHaveBeenCalledWith('Choose at most 100 images at a time.');
    expect(actions.matchCoverFiles).not.toHaveBeenCalled();
    actions.matchCoverFiles.mockResolvedValue({ success: false, error: 'Could not match the file names.' });
    await pick([photo('1.jpg')]);
    expect(toast.error).toHaveBeenLastCalledWith('Could not match the file names.');
  });

  it('looks up covers online only when a title has an ISBN, and downloads the photo list', async () => {
    await open('Covers');
    expect(button('Find missing covers')).toBeDisabled();
    actions.getTitlesWithoutCover.mockResolvedValue('Photo file name,Title\n4622.jpg,Noli');
    await clickElement(button('Download list of titles with no cover'));
    await settle();
    expect(downloads.map(({ name }) => name)).toEqual(['titles_without_covers.csv']);
    cleanupClients();

    actions.getCoverSummary.mockResolvedValue({ success: true, data: { titles: 10, missing: 4, missingWithIsbn: 3 } });
    actions.queueCoverLookup.mockResolvedValue({ success: true, data: { jobId: 'job', queued: 3 } });
    await open('Covers');
    await clickElement(button('Find missing covers'));
    await settle();
    expect(task.refreshJobs).toHaveBeenCalledWith('job');
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('3 titles'));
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
