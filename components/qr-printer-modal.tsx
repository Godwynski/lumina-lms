'use client';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Printer } from 'lucide-react';

interface QRLabel {
  qrString: string;
  accessionNumber?: string | null;
  /** When the sheet covers several books. */
  title?: string;
}

interface QRPrinterModalProps {
  bookTitle: string;
  /** One label. */
  qrString?: string;
  accessionNumber?: string | null;
  /** A sheet of labels, one per copy (P5-INV-013). */
  labels?: QRLabel[];
  triggerLabel?: string;
  directPrint?: boolean;
}

export function QRPrinterModal({ qrString, accessionNumber, labels, bookTitle, triggerLabel = 'Print QR', directPrint = false }: QRPrinterModalProps) {
  const [open, setOpen] = useState(false);
  const [dataUrls, setDataUrls] = useState<Record<string, string>>({});
  const [printError, setPrintError] = useState('');
  const printSheet = useRef<HTMLDivElement>(null);
  const items: QRLabel[] = labels ?? (qrString ? [{ qrString, accessionNumber }] : []);
  const key = items.map((l) => l.qrString).join('|');

  useEffect(() => {
    if (!open || !key) return;
    let current = true;
    const codes = key.split('|');
    import('qrcode')
      .then(({ default: QRCode }) => Promise.all(codes.map((code) => QRCode.toDataURL(code, { width: 128, margin: 1 }))))
      .then((urls: string[]) => {
        if (current) setDataUrls(Object.fromEntries(codes.map((code, i) => [code, urls[i]])));
      })
      .catch((err: Error) => {
        if (!current) return;
        if (directPrint) {
          setPrintError('Could not prepare the QR labels. Try printing again.');
          setOpen(false);
        } else {
          console.error('Error generating QR', err);
        }
      });
    return () => { current = false; };
  }, [open, key, directPrint]);

  useEffect(() => {
    if (!directPrint || !open || !key || !printSheet.current) return;
    if (!key.split('|').every((code) => dataUrls[code])) return;
    let current = true;
    const finish = () => setOpen(false);
    const images = Array.from(printSheet.current.querySelectorAll('img'));
    void Promise.all(images.map((image) => image.decode?.())).then(() => {
      if (!current) return;
      window.addEventListener('afterprint', finish, { once: true });
      window.print();
    }).catch(() => {
      if (!current) return;
      setPrintError('Could not prepare the QR labels. Try printing again.');
      finish();
    });
    return () => {
      current = false;
      window.removeEventListener('afterprint', finish);
    };
  }, [open, key, directPrint, dataUrls]);

  const label = (item: QRLabel, bordered: string, compact = false) => (
    <div key={item.qrString} className={`${bordered} ${compact ? 'w-[142px] min-h-[150px] p-2' : 'w-[200px] h-[200px] p-4'} shrink-0 break-inside-avoid bg-white text-black flex flex-col items-center justify-center`}>
      {dataUrls[item.qrString] && (
        <img src={dataUrls[item.qrString]} alt={bordered === 'border rounded-lg' ? `QR Code for ${item.title ?? bookTitle}${items.length > 1 ? ` (${item.qrString})` : ''}` : ''} className="w-24 h-24 mb-2" />
      )}
      <p className="text-xs text-center font-bold break-words w-full px-2 line-clamp-2">{item.title ?? bookTitle}</p>
      <p className="text-xs text-neutral-700">{item.qrString}</p>
      {item.accessionNumber && <p className="text-xs text-neutral-700">{item.accessionNumber}</p>}
    </div>
  );

  return (
    <>
      {directPrint ? (
        <>
          <Button type="button" variant="outline" size="sm" disabled={open || items.length === 0} onClick={() => {
            setPrintError('');
            setDataUrls({});
            setOpen(true);
          }}>
            <Printer className="mr-2 h-4 w-4" />
            {open ? 'Preparing labels…' : triggerLabel}
          </Button>
          {printError && <p role="alert" className="basis-full text-destructive">{printError}</p>}
        </>
      ) : <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" disabled={items.length === 0}>
            <Printer className="mr-2 h-4 w-4" />
            {triggerLabel}
          </Button>
        </DialogTrigger>
        <DialogContent className="z-[10000] flex max-h-[90dvh] flex-col overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{items.length > 1 ? `Print ${items.length} QR Labels` : 'Print QR Label'}</DialogTitle>
            <DialogDescription>
              {items.length > 1 ? `Print one QR label for each copy${items[0].title ? '' : ' of this book'}.` : 'Configure and print a QR code label for this book.'}
            </DialogDescription>
          </DialogHeader>

          <div className="flex min-h-32 flex-1 flex-col items-center space-y-4 overflow-y-auto py-2">
            <div className="flex flex-wrap justify-center gap-3">{items.map((item) => label(item, 'border rounded-lg'))}</div>
            <p className="text-sm text-muted-foreground text-center">
              Load adhesive sticker paper into your printer before continuing.
            </p>
          </div>

          <div className="flex shrink-0 justify-end space-x-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => window.print()}>{items.length > 1 ? 'Print Labels' : 'Print Label'}</Button>
          </div>
        </DialogContent>
      </Dialog>}

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={printSheet}
          data-qr-print-sheet="true"
          aria-hidden="true"
          className="hidden print:flex print:flex-wrap print:content-start print:gap-2 print:bg-white"
        >
          <style>{`@media print { body > *:not([data-qr-print-sheet="true"]) { display: none !important; } }`}</style>
          {items.map((item) => label(item, 'border border-black', directPrint))}
        </div>,
        document.body
      )}
    </>
  );
}
