import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { inflateRaw } from "node:zlib";
import { promisify } from "node:util";
import { z } from "zod";
import { DataError, GuestSchema, type Database, type Guest } from "@/lib/data";

export const importFields = ["id", "name", "aliases", "phone", "tableId", "tableName", "partySize", "category", "vip", "notes"] as const;
export type ImportMapping = Partial<Record<(typeof importFields)[number], string>>;
type ImportIssue = { row: number; field: string; message: string };
const aliases: Record<string, string[]> = {
  id: ["id", "guestid"], name: ["name", "fullname", "guestname"], aliases: ["aliases", "alias", "alternativenames"],
  phone: ["phone", "phonenumber", "mobile", "telephone"], tableId: ["table", "tableid", "tablenumber", "tableno"],
  tableName: ["tablename", "seatingname"],
  partySize: ["partysize", "party", "guests", "seats"], category: ["category", "group", "side"], vip: ["vip", "isvip"], notes: ["notes", "note"],
};
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const inflate = promisify(inflateRaw);

/** Inspect and boundedly inflate the ZIP before the workbook parser allocates objects.
 * Central-directory size claims alone are insufficient: a forged entry can lie
 * about its expanded size, so the actual inflation is also strictly bounded.
 */
export async function validateWorkbookArchive(bytes: Buffer) {
  const invalid = () => new DataError("INVALID_WORKBOOK_ARCHIVE", "The workbook archive is malformed or unsupported. Save a fresh .xlsx file and try again.");
  const limited = () => new DataError("WORKBOOK_TOO_LARGE", "This workbook expands beyond the safe import limits. Copy the guest worksheet into a smaller workbook or use CSV.", 413);
  let end = -1;
  for (let position = bytes.length - 22; position >= Math.max(0, bytes.length - 65_557); position--) {
    if (bytes.readUInt32LE(position) === 0x06054b50 && position + 22 + bytes.readUInt16LE(position + 20) === bytes.length) { end = position; break; }
  }
  if (end < 0 || bytes.readUInt16LE(end + 4) !== 0 || bytes.readUInt16LE(end + 6) !== 0) throw invalid();
  const count = bytes.readUInt16LE(end + 10); const centralSize = bytes.readUInt32LE(end + 12); const centralStart = bytes.readUInt32LE(end + 16);
  if (count !== bytes.readUInt16LE(end + 8) || count === 0 || centralStart + centralSize !== end) throw invalid();
  if (count > 1000) throw limited();
  let offset = centralStart; let expandedTotal = 0; let worksheetRows = 0;
  const names = new Set<string>(); const ranges: { start: number; end: number }[] = [];
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || bytes.readUInt32LE(offset) !== 0x02014b50) throw invalid();
    const flags = bytes.readUInt16LE(offset + 8); const method = bytes.readUInt16LE(offset + 10);
    const compressed = bytes.readUInt32LE(offset + 20); const expanded = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28); const extraLength = bytes.readUInt16LE(offset + 30); const commentLength = bytes.readUInt16LE(offset + 32); const local = bytes.readUInt32LE(offset + 42);
    if (offset + 46 + nameLength + extraLength + commentLength > end || flags & 1 || ![0, 8].includes(method) || local + 30 > centralStart || bytes.readUInt32LE(local) !== 0x04034b50) throw invalid();
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength); const name = nameBytes.toString("utf8");
    if (!name || names.has(name) || name.startsWith("/") || name.includes("\\") || name.includes("\0") || name.split("/").includes("..")) throw invalid();
    names.add(name);
    const localNameLength = bytes.readUInt16LE(local + 26); const localExtraLength = bytes.readUInt16LE(local + 28); const contentStart = local + 30 + localNameLength + localExtraLength;
    if (bytes.readUInt16LE(local + 6) !== flags || bytes.readUInt16LE(local + 8) !== method || !bytes.subarray(local + 30, local + 30 + localNameLength).equals(nameBytes) || contentStart + compressed > centralStart) throw invalid();
    ranges.push({ start: local, end: contentStart + compressed });
    expandedTotal += expanded;
    if (expanded > 16 * 1024 * 1024 || expandedTotal > 32 * 1024 * 1024 || (expanded > 1024 * 1024 && expanded > Math.max(1, compressed) * 200)) throw limited();
    const compressedBytes = bytes.subarray(contentStart, contentStart + compressed);
    let content: Buffer;
    try { content = method === 0 ? compressedBytes : await inflate(compressedBytes, { maxOutputLength: Math.max(1, expanded) }); } catch { throw invalid(); }
    if (content.length !== expanded) throw invalid();
    if (name.endsWith(".xml") || name.endsWith(".rels")) {
      const xml = content.toString("utf8");
      if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw invalid();
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
        for (const row of xml.matchAll(/<row\b([^>]*)>/g)) {
          worksheetRows++;
          const rowNumber = /\br=["'](\d+)["']/.exec(row[1]);
          if (worksheetRows > 10_001 || (rowNumber && Number(rowNumber[1]) > 10_001)) throw limited();
        }
      }
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  ranges.sort((a, b) => a.start - b.start);
  if (offset !== end || ranges.some((range, index) => index > 0 && range.start < ranges[index - 1].end) || !names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) throw invalid();
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let value = ""; let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') { value += '"'; index++; }
      else if (!quoted && value.length) throw new DataError("INVALID_CSV", "A CSV quote appears inside an unquoted field.");
      else quoted = !quoted;
    } else if (char === "," && !quoted) { row.push(value); value = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += char;
  }
  if (quoted) throw new DataError("INVALID_CSV", "The CSV contains an unfinished quoted field.");
  if (value.length || row.length) { row.push(value); rows.push(row); }
  return rows;
}

export const ImportRowSchema = GuestSchema.omit({ createdAt: true, updatedAt: true }).extend({ active: z.boolean().default(true) });

export function validateImportRows(input: unknown[], db: Database) {
  if (!input.length || input.length > 10_000) throw new DataError("IMPORT_SIZE", "Import between 1 and 10,000 guest rows at a time.");
  const errors: ImportIssue[] = []; const warnings: ImportIssue[] = []; const guests: Guest[] = [];
  const ids = new Set(db.guests.map((guest) => guest.id));
  const names = new Set(db.guests.map((guest) => normalize(guest.name)));
  const phones = new Set(db.guests.map((guest) => guest.phone.replace(/\D/g, "")).filter(Boolean));
  const now = new Date().toISOString();
  input.forEach((row, index) => {
    const parsed = ImportRowSchema.safeParse(row);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push({ row: index + 2, field: issue.path.join("."), message: issue.message });
      return;
    }
    const guest = { ...parsed.data, createdAt: now, updatedAt: now };
    if (ids.has(guest.id)) errors.push({ row: index + 2, field: "id", message: `Guest ID ${guest.id} is already in use.` });
    ids.add(guest.id);
    if (!db.tables.some((table) => table.id === guest.tableId && table.active)) errors.push({ row: index + 2, field: "tableId", message: `Unknown or inactive table: ${guest.tableId}. Create the table first.` });
    const name = normalize(guest.name); const phone = guest.phone.replace(/\D/g, "");
    if (names.has(name)) warnings.push({ row: index + 2, field: "name", message: `A guest named ${guest.name} may already exist.` });
    if (phone && phones.has(phone)) warnings.push({ row: index + 2, field: "phone", message: "This phone number appears on another invitation." });
    names.add(name); if (phone) phones.add(phone); guests.push(guest);
  });
  return { guests, errors, warnings, validCount: input.length - new Set(errors.map((issue) => issue.row)).size, totalRows: input.length };
}

export async function previewImport(file: File, suppliedMapping: unknown, db: Database) {
  if (file.size > 8 * 1024 * 1024) throw new DataError("FILE_TOO_LARGE", "Files must be smaller than 8 MB.", 413);
  let cells: string[][];
  if (file.name.toLowerCase().endsWith(".csv")) cells = parseCsv(await file.text());
  else if (file.name.toLowerCase().endsWith(".xlsx")) {
    const workbook = new ExcelJS.Workbook();
    const bytes = Buffer.from(await file.arrayBuffer());
    await validateWorkbookArchive(bytes);
    try { await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer); } catch { throw new DataError("INVALID_WORKBOOK", "This Excel workbook could not be read. Save it as .xlsx or CSV and try again."); }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new DataError("EMPTY_FILE", "The workbook has no worksheets.");
    if (sheet.rowCount > 10_001 || sheet.columnCount > 100) throw new DataError("IMPORT_SIZE", "Use at most 10,000 rows and 100 columns.");
    cells = [];
    sheet.eachRow({ includeEmpty: true }, (row) => {
      const values: string[] = [];
      for (let index = 1; index <= sheet.columnCount; index++) {
        const cell = row.getCell(index);
        if (cell.type === ExcelJS.ValueType.Formula) throw new DataError("FORMULA_IMPORT", `Cell ${cell.address} contains a formula. Paste its value before importing.`);
        values.push(cell.text);
      }
      cells.push(values);
    });
  } else throw new DataError("INVALID_FILE_TYPE", "Choose an .xlsx or .csv file.");
  if (cells.length < 2) throw new DataError("EMPTY_FILE", "The file needs a header row and at least one guest.");
  const headers = cells[0].map((value) => value.trim());
  if (headers.length > 100 || new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) throw new DataError("INVALID_HEADERS", "Use at most 100 columns with unique header names.");
  const mapping: ImportMapping = {};
  if (suppliedMapping !== undefined) {
    const parsed = z.partialRecord(z.enum(importFields), z.string()).safeParse(suppliedMapping);
    if (!parsed.success) throw new DataError("INVALID_MAPPING", "Column mappings must contain supported field names and column headers.");
    Object.assign(mapping, parsed.data);
  } else for (const field of importFields) mapping[field] = headers.find((header) => aliases[field].includes(normalize(header)));
  for (const [field, header] of Object.entries(mapping)) if (header && !headers.includes(header)) throw new DataError("INVALID_MAPPING", `Column ${header} mapped to ${field} does not exist.`);
  const rows = cells.slice(1).filter((row) => row.some((value) => value.trim())).map((row) => {
    const field = (name: (typeof importFields)[number]) => mapping[name] ? (row[headers.indexOf(mapping[name]!) ] || "").trim() : "";
    const tableValue = field("tableId") || field("tableName");
    const matches = db.tables.filter((item) => item.id.toLowerCase() === tableValue.toLowerCase() || item.number.toLowerCase() === tableValue.toLowerCase() || (!field("tableId") && item.name.toLowerCase() === tableValue.toLowerCase()));
    const table = matches.length === 1 ? matches[0] : undefined;
    const vipValue = field("vip").toLowerCase();
    const vip = ["true", "yes", "y", "1", "vip"].includes(vipValue) ? true : ["", "false", "no", "n", "0"].includes(vipValue) ? false : vipValue;
    return { id: field("id") || `G-${randomUUID()}`, name: field("name"), aliases: field("aliases").split(/[;|]/).map((value) => value.trim()).filter(Boolean), phone: field("phone"), tableId: table?.id || tableValue, partySize: field("partySize") ? Number(field("partySize")) : 1, category: field("category"), vip, notes: field("notes"), active: true };
  });
  const validation = validateImportRows(rows, db);
  return { headers, mapping, rows, errors: validation.errors, warnings: validation.warnings, validCount: validation.validCount, totalRows: validation.totalRows };
}
