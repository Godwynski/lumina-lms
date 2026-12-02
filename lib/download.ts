/** Saves text the page already has as a file. */
export function downloadFile(name: string, content: BlobPart | Blob, type = "application/octet-stream") {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The mark at the start makes Excel read the file as UTF-8, so "Ñ" stays "Ñ". */
export const downloadCsv = (name: string, csv: string) => downloadFile(name, `﻿${csv}`, "text/csv;charset=utf-8");
