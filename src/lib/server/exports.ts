import ExcelJS from "exceljs";
import { getGuestStates, type Database, type AuditEntry } from "@/lib/data";

export function filterAudit(entries: AuditEntry[], params: URLSearchParams) {
  const actor = params.get("actor") || ""; const action = params.get("action") || ""; const guest = params.get("guest") || "";
  const from = params.get("from") || ""; const to = params.get("to") || "";
  return entries.filter((entry) => (!actor || entry.actorUserId === actor) && (!action || entry.action.toLowerCase().includes(action.toLowerCase())) && (!guest || entry.entityId === guest) && (!from || entry.timestamp >= from) && (!to || entry.timestamp <= (to.length === 10 ? `${to}T23:59:59.999Z` : to)));
}

export function formulaSafe(value: unknown): string {
  const result = value === null || value === undefined ? "" : String(value);
  return /^[\s]*[=+@\-\t\r]/.test(result) ? `'${result}` : result;
}

export async function exportReport(db: Database, resource: string, format: string, params: URLSearchParams) {
  const states = getGuestStates(db.checkins); const tables = new Map(db.tables.map((table) => [table.id, table])); const users = new Map(db.users.map((user) => [user.id, user]));
  let rows: Record<string, unknown>[];
  if (resource === "guests") rows = db.guests.map((guest) => ({ ID: guest.id, Name: guest.name, Aliases: guest.aliases.join("; "), Phone: guest.phone, Table: tables.get(guest.tableId)?.number || "", "Table name": tables.get(guest.tableId)?.name || "", "Party size": guest.partySize, Category: guest.category, VIP: guest.vip ? "Yes" : "No", Notes: guest.notes, Active: guest.active ? "Yes" : "No" }));
  else if (resource === "checkins") rows = db.guests.map((guest) => {
    const state = states.get(guest.id) || { arrived: 0, firstArrival: null, lastEvent: null }; const last = state.lastEvent;
    return { ID: guest.id, Guest: guest.name, Table: tables.get(guest.tableId)?.number || "", Category: guest.category, "Party size": guest.partySize, Arrived: state.arrived, "First arrival": state.firstArrival?.timestamp || "", "Last event": last?.event || "", "Last event time": last?.timestamp || "", Usher: users.get(last?.usherId || "")?.name || "", Entrance: last?.entrance || "", "Table at last event": last?.tableNumber || "" };
  });
  else rows = filterAudit(db.audit, params).map((entry) => ({ ID: entry.id, Timestamp: entry.timestamp, Actor: users.get(entry.actorUserId)?.name || entry.actorUserId, Action: entry.action, "Entity type": entry.entityType, "Entity ID": entry.entityId, Metadata: JSON.stringify(entry.metadata), "IP address": entry.ipAddress || "" }));
  const headers = rows.length ? Object.keys(rows[0]) : resource === "audit" ? ["ID", "Timestamp", "Actor", "Action", "Entity type", "Entity ID", "Metadata", "IP address"] : ["ID", "Name"];
  const filename = `wedding-${resource}-${new Date().toISOString().slice(0, 10)}.${format}`;
  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook(); workbook.creator = "Ever After Reception";
    const sheet = workbook.addWorksheet(resource); sheet.columns = headers.map((header) => ({ header, key: header, width: Math.max(18, header.length + 3) }));
    rows.forEach((row) => sheet.addRow(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "number" ? value : formulaSafe(value)]))));
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF31584E" } }; sheet.views = [{ state: "frozen", ySplit: 1 }];
    const bytes = await workbook.xlsx.writeBuffer();
    return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
  }
  const quote = (value: unknown) => `"${formulaSafe(value).replace(/"/g, '""')}"`;
  const csv = "\uFEFF" + [headers.map(quote).join(","), ...rows.map((row) => headers.map((key) => quote(row[key])).join(","))].join("\r\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
}
