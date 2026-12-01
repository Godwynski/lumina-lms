// Writes a made-up accession register to try the import with: npx tsx scripts/make-mock-register.ts <output.xlsx> [titles]
import * as XLSX from "xlsx";
import { mockRegisterSheets } from "../lib/demo/register";

const [output, titles = "300"] = process.argv.slice(2);
if (!output) throw new Error("Give the output file, for example: npx tsx scripts/make-mock-register.ts C:/Temp/mock-register.xlsx");
const workbook = XLSX.utils.book_new();
for (const { name, rows } of mockRegisterSheets(Number(titles))) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
XLSX.writeFile(workbook, output);
console.log(`Wrote ${output}`);
