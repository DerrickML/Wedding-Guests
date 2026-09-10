"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Archive,
  Check,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Database,
  FileCheck2,
  FileSpreadsheet,
  Heart,
  History,
  Info,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { clearPrivateData } from "@/lib/offline/cache";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Pagination,
  SaveButton,
  Select,
  Toggle,
  date,
  errorMessage,
  formText,
  inputClass,
  number,
  primaryClass,
  request,
  secondaryClass,
  type AdminProps,
  type AuditEntry,
  type Settings,
} from "./shared";
import type { BackupInfo } from "@/lib/data/schemas";

type ImportRow = {
  id?: string;
  name: string;
  aliases: string[];
  phone: string;
  tableId: string;
  partySize: number;
  category: string;
  vip: boolean;
  notes: string;
};
type ImportIssue = { row: number; field: string; message: string };
type Preview = {
  headers: string[];
  rows: ImportRow[];
  errors: ImportIssue[];
  warnings: (ImportIssue | string)[];
  mapping: Record<string, string>;
  validCount: number;
  totalRows: number;
};
const importFields = [
  { key: "name", label: "Guest name", required: true },
  { key: "tableId", label: "Table number / ID", required: false },
  { key: "tableName", label: "Table name (optional)", required: false },
  { key: "partySize", label: "Party size", required: false },
  { key: "aliases", label: "Aliases", required: false },
  { key: "phone", label: "Phone", required: false },
  { key: "category", label: "Category / side", required: false },
  { key: "vip", label: "VIP", required: false },
  { key: "notes", label: "Notes", required: false },
  { key: "id", label: "Guest ID (optional)", required: false },
];

export function ImportGuests({ data, reload, notice }: AdminProps) {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  async function validate(
    selectedFile: File,
    nextStep: number,
    selectedMapping?: Record<string, string>,
  ) {
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", selectedFile);
    if (selectedMapping)
      form.append("mapping", JSON.stringify(selectedMapping));
    try {
      const result = await request<Preview>(
        "/api/admin/import/preview",
        "POST",
        form,
      );
      setPreview(result);
      setMapping(result.mapping);
      setStep(nextStep);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  async function choose(selected?: File) {
    if (busy) return;
    if (!selected) return;
    if (!/\.(csv|xlsx)$/i.test(selected.name)) {
      setError("Please choose an Excel (.xlsx) or CSV file.");
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setError("Choose a file smaller than 10 MB.");
      return;
    }
    setFile(selected);
    await validate(selected, 2);
  }
  async function apply() {
    if (!preview || preview.errors.length) return;
    setBusy(true);
    setError("");
    try {
      await request("/api/admin/import/apply", "POST", { rows: preview.rows });
      await reload();
      setStep(4);
      notice(`${preview.validCount} invitations imported successfully.`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  function downloadTemplate() {
    const text =
      "Name,Aliases,Phone,Table,Party Size,Category,VIP,Notes\r\nFlorence Bennett,The Bennetts,,1,2,Friends,No,\r\n";
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "wedding-guest-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <>
      <PageHeader
        eyebrow="From your spreadsheet to their seats"
        title="Import guests"
        description="A simple, guided way to bring your guest list together."
      >
        <button onClick={downloadTemplate} className={secondaryClass}>
          <ArrowDownToLine size={15} /> Download template
        </button>
      </PageHeader>
      <div className="mb-7 flex max-w-2xl items-center">
        {["Upload file", "Match columns", "Review & import"].map(
          (label, index) => (
            <div key={label} className="flex flex-1 items-center">
              <div className="flex flex-col items-center gap-2 text-center sm:flex-row sm:gap-2.5 sm:text-left">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs ${step > index + 1 ? "bg-[#7f9a68] text-white" : step === index + 1 ? "bg-[#e4eddb] font-semibold text-[#607c46] ring-4 ring-[#f4f7ef]" : "bg-[#f0f3eb] text-[#6f7565]"}`}
                >
                  {step > index + 1 ? <Check size={14} /> : index + 1}
                </span>
                <span
                  className={`text-[11px] ${step >= index + 1 ? "font-medium text-[#61774c]" : "text-[#6c7362]"}`}
                >
                  {label}
                </span>
              </div>
              {index < 2 && (
                <span className="mx-2 h-px min-w-1 flex-1 bg-[#e1e8d8] sm:mx-3" />
              )}
            </div>
          ),
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="mb-5 rounded-xl bg-[#fff0eb] p-4 text-sm text-[#a65a48]"
        >
          {error}
        </div>
      )}
      {step === 1 && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <Card className="p-6 sm:p-8">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void choose(event.dataTransfer.files[0]);
              }}
              className={`flex min-h-80 flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${dragging ? "border-[#97af7e] bg-[#f0f6e7]" : "border-[#dce5d1] bg-[#fafbf7]"}`}
            >
              <span className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf3e5] text-[#69785b]">
                {busy ? (
                  <LoaderCircle size={30} className="animate-spin" />
                ) : (
                  <UploadCloud size={30} strokeWidth={1.4} />
                )}
              </span>
              <h2 className="font-display text-2xl text-[#5b724c]">
                Your guest list starts here
              </h2>
              <p className="mt-3 text-xs leading-relaxed text-[#6c7562]">
                Drop your spreadsheet here, or choose a file.
                <br />
                Excel (.xlsx) or CSV · Up to 10 MB
              </p>
              <button
                disabled={busy}
                onClick={() => fileInput.current?.click()}
                className={`${primaryClass} mt-6`}
              >
                {busy ? "Reading your file…" : "Choose spreadsheet"}
              </button>
              <input
                ref={fileInput}
                type="file"
                className="sr-only"
                accept=".xlsx,.csv"
                aria-label="Choose guest spreadsheet"
                onChange={(event) => void choose(event.target.files?.[0])}
              />
            </div>
          </Card>
          <Card className="h-fit p-6">
            <h2 className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#62784f]">
              <FileCheck2 size={17} /> A little preparation
            </h2>
            <div className="space-y-4 text-xs leading-relaxed text-[#6a735f]">
              <p>
                <span className="font-medium text-[#637652]">
                  One row, one invitation.
                </span>
                <br />
                Use party size for families or couples.
              </p>
              <p>
                <span className="font-medium text-[#637652]">
                  Create your tables first.
                </span>
                <br />
                Use the same table number or ID in your spreadsheet.
              </p>
              <p>
                <span className="font-medium text-[#637652]">
                  Review before anything changes.
                </span>
                <br />
                We check every row and create a backup before importing.
              </p>
            </div>
            <Link
              href="/admin/tables"
              className="mt-6 inline-flex min-h-10 items-center gap-1 text-xs font-medium text-[#637754]"
            >
              Manage tables <ArrowRight size={13} />
            </Link>
          </Card>
        </div>
      )}
      {step === 2 && preview && (
        <Card className="p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf3e5] text-[#667757]">
              <FileSpreadsheet size={23} />
            </span>
            <div>
              <h2 className="text-sm font-medium text-[#5e754c]">
                {file?.name}
              </h2>
              <p className="mt-1 text-xs text-[#6b7460]">
                {preview.totalRows} rows found · Match your columns below
              </p>
            </div>
          </div>
          <p className="mb-6 max-w-2xl text-xs leading-relaxed text-[#6e7664]">
            We matched the columns we recognized. Check each match, especially
            the guest name and either table number or table name. Optional
            columns can be left unmapped.
          </p>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {importFields.map((field) => (
              <Field
                key={field.key}
                label={`${field.label}${field.required ? " *" : ""}`}
              >
                <Select
                  value={mapping[field.key] ?? ""}
                  onChange={(event) =>
                    setMapping({ ...mapping, [field.key]: event.target.value })
                  }
                >
                  <option value="">
                    {field.required ? "Select a column" : "Not included"}
                  </option>
                  {preview.headers.map((header, index) => (
                    <option key={`${header}-${index}`}>{header}</option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          <div className="mt-8 flex justify-between gap-3 border-t border-[#e8eede] pt-5">
            <button
              className={secondaryClass}
              onClick={() => setStep(1)}
              disabled={busy}
            >
              <ArrowLeft size={14} /> Change file
            </button>
            <button
              className={primaryClass}
              disabled={
                busy ||
                !mapping.name ||
                (!mapping.tableId && !mapping.tableName)
              }
              onClick={() => file && void validate(file, 3, mapping)}
            >
              {busy ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <CheckCheck size={16} />
              )}
              {busy ? "Checking every row…" : "Validate & preview"}
            </button>
          </div>
        </Card>
      )}
      {step === 3 && preview && (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-3">
            {[
              {
                label: "Invitations ready",
                value: preview.validCount,
                color: "green",
              },
              {
                label: "Rows to correct",
                value: preview.errors.length,
                color: preview.errors.length ? "red" : "neutral",
              },
              {
                label: "Things to review",
                value: preview.warnings.length,
                color: "gold",
              },
            ].map((item) => (
              <Card key={item.label} className="p-5">
                <p className="text-xs text-[#69735f]">{item.label}</p>
                <p
                  className={`mt-3 text-3xl font-medium ${item.color === "red" ? "text-[#946752]" : item.color === "gold" ? "text-[#81724c]" : "text-[#60774c]"}`}
                >
                  {number(item.value)}
                </p>
              </Card>
            ))}
          </div>
          {!!preview.errors.length && (
            <Card className="mb-5 !border-[#efdccf] !bg-[#fdf8f3] p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-[#956a55]">
                <AlertTriangle size={17} /> Please correct these rows before
                importing
              </h2>
              <div className="max-h-60 space-y-2 overflow-y-auto text-xs text-[#816c5a]">
                {preview.errors.map((issue, index) => (
                  <p key={index}>
                    <span className="font-semibold">Row {issue.row}</span> ·{" "}
                    {issue.field}: {issue.message}
                  </p>
                ))}
              </div>
              <p className="mt-4 text-xs text-[#7f7060]">
                No guests will be imported until the whole file is valid.
              </p>
            </Card>
          )}
          {!!preview.warnings.length && (
            <Card className="mb-5 !border-[#e9e3ce] !bg-[#fcfaf2] p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-[#7e714c]">
                <Info size={16} /> Review these possible duplicates or table
                warnings
              </h2>
              <div className="max-h-48 space-y-2 overflow-y-auto text-xs leading-relaxed text-[#7d7257]">
                {preview.warnings.map((warning, index) => (
                  <p key={index}>
                    {typeof warning === "string"
                      ? warning
                      : `Row ${warning.row} · ${warning.message}`}
                  </p>
                ))}
              </div>
            </Card>
          )}
          <Card className="overflow-hidden">
            <div className="border-b border-[#e9eede] px-5 py-4">
              <h2 className="text-sm font-medium text-[#667b53]">
                Preview your guest list
              </h2>
              <p className="mt-1 text-[11px] text-[#6f7764]">
                Showing the first {Math.min(10, preview.rows.length)}{" "}
                invitations
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f8faf4] text-[10px] text-[#6d7664]">
                  <tr>
                    {["GUEST", "TABLE", "PARTY", "CATEGORY", "VIP"].map(
                      (heading) => (
                        <th key={heading} className="px-5 py-3 font-medium">
                          {heading}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 10).map((row, index) => (
                    <tr
                      key={index}
                      className="border-t border-[#edf1e5] text-[#667654]"
                    >
                      <td className="px-5 py-4 font-medium">{row.name}</td>
                      <td className="px-5 py-4">
                        {data.tables.find((table) => table.id === row.tableId)
                          ?.number ?? row.tableId}
                      </td>
                      <td className="px-5 py-4">{row.partySize}</td>
                      <td className="px-5 py-4">{row.category || "—"}</td>
                      <td className="px-5 py-4">
                        {row.vip ? (
                          <Sparkles size={13} className="text-[#7e7048]" />
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#e9eee0] p-5">
              <p className="flex items-center gap-1.5 text-[11px] text-[#6d7864]">
                <ShieldCheck size={14} />A verified backup is created before
                import.
              </p>
              <div className="flex gap-2">
                <button
                  className={secondaryClass}
                  onClick={() => setStep(2)}
                  disabled={busy}
                >
                  <ArrowLeft size={14} />
                  Back
                </button>
                <button
                  className={primaryClass}
                  onClick={() => void apply()}
                  disabled={
                    busy || !!preview.errors.length || !preview.validCount
                  }
                >
                  {busy ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <CheckCheck size={16} />
                  )}
                  {busy
                    ? "Importing…"
                    : `Import ${preview.validCount} invitations`}
                </button>
              </div>
            </div>
          </Card>
        </>
      )}
      {step === 4 && (
        <Card>
          <EmptyState
            icon={CircleCheck}
            title="Everyone has a place"
            description={`${preview?.validCount ?? 0} invitations are now on your guest list. Ask your ushers to refresh their guest list to pick up the changes.`}
          >
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={() => {
                  setStep(1);
                  setFile(null);
                  setPreview(null);
                }}
                className={secondaryClass}
              >
                Import another file
              </button>
              <Link className={primaryClass} href="/admin/guests">
                View guest list <ArrowRight size={14} />
              </Link>
            </div>
          </EmptyState>
        </Card>
      )}
    </>
  );
}

export function Exports() {
  const reports = [
    {
      id: "guests",
      icon: Users,
      title: "Guest list",
      description:
        "Every invitation, with party size, category and the latest table assignment.",
      detail: "Your complete seating reference",
    },
    {
      id: "checkins",
      icon: CheckCheck,
      title: "Arrival report",
      description:
        "Guest arrivals, party counts, times, entrances and the team members who welcomed them.",
      detail: "The story of your reception",
    },
    {
      id: "audit",
      icon: History,
      title: "Activity & audit",
      description:
        "A detailed record of changes, imports, settings updates and administrative actions.",
      detail: "A clear record of every change",
    },
  ];
  return (
    <>
      <PageHeader
        eyebrow="Beautifully organized, easy to share"
        title="Reports & exports"
        description="Take a fresh copy of your event information whenever you need it."
      />
      <div className="grid gap-5 lg:grid-cols-3">
        {reports.map((report) => (
          <Card key={report.id} className="flex flex-col p-6">
            <span className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#edf3e5] text-[#647854]">
              <report.icon size={26} strokeWidth={1.5} />
            </span>
            <h2 className="font-display text-2xl text-[#5e784c]">
              {report.title}
            </h2>
            <p className="mb-6 mt-3 text-xs leading-relaxed text-[#6a745f]">
              {report.description}
            </p>
            <p className="mb-4 mt-auto text-[10px] text-[#6e7564]">
              {report.detail}
            </p>
            <div className="flex flex-wrap gap-2 border-t border-[#e8eedf] pt-5">
              <a
                download
                href={`/api/admin/export/${report.id}?format=xlsx`}
                className={`${primaryClass} flex-1`}
              >
                <FileSpreadsheet size={15} />
                Excel
              </a>
              <a
                download
                href={`/api/admin/export/${report.id}?format=csv`}
                className={`${secondaryClass} flex-1`}
              >
                <ArrowDownToLine size={15} />
                CSV
              </a>
            </div>
          </Card>
        ))}
      </div>
      <div className="mt-6 flex items-start gap-2 rounded-xl bg-[#eef3e6] p-4 text-xs leading-relaxed text-[#6a795a]">
        <Info size={16} className="mt-0.5 shrink-0" />
        <p>
          Each download reflects the latest saved information. For a filtered
          audit report, choose your filters on the{" "}
          <Link
            href="/admin/audit"
            className="font-medium underline underline-offset-2"
          >
            activity & audit page
          </Link>
          .
        </p>
      </div>
    </>
  );
}

export function Backups({ data, notice }: AdminProps) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<BackupInfo | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setBackups(await request<BackupInfo[]>("/api/admin/backups"));
    } catch (failure) {
      notice(errorMessage(failure), true);
    } finally {
      setLoading(false);
    }
  }, [notice]);
  useEffect(() => {
    void load();
  }, [load]);
  async function create() {
    setBusy(true);
    try {
      await request("/api/admin/backups", "POST");
      await load();
      notice("A verified snapshot has been saved. Your event is backed up.");
    } catch (failure) {
      notice(errorMessage(failure), true);
    } finally {
      setBusy(false);
    }
  }
  async function restore(event: FormEvent) {
    event.preventDefault();
    if (!selected || confirmation !== "RESTORE") return;
    setBusy(true);
    setError("");
    try {
      await request(`/api/admin/backups/${selected.id}/restore`, "POST");
      await clearPrivateData().catch(() => {});
      // A restore invalidates every session; a full reload clears the in-memory directory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login?restored=1");
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        eyebrow="A little peace of mind"
        title="Backups & recovery"
        description="Verified snapshots keep the details of your day safe."
      >
        <button
          onClick={() => void create()}
          disabled={busy}
          className={primaryClass}
        >
          {busy && !selected ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <Archive size={16} />
          )}
          {busy && !selected ? "Saving snapshot…" : "Create backup"}
        </button>
      </PageHeader>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-[#6b7361]">Automatic snapshots</p>
          <p className="mt-3 text-xl font-medium text-[#60774c]">
            Every {data.settings.backupIntervalMinutes} minutes
          </p>
          <p className="mt-2 text-[11px] text-[#6d7464]">
            While the application is running
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-[#6b7361]">Saved snapshots</p>
          <p className="mt-3 text-xl font-medium text-[#60774c]">
            {backups.length} available
          </p>
          <p className="mt-2 text-[11px] text-[#6d7464]">
            Keeping the latest {data.settings.backupRetentionCount}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-[#6b7361]">Latest backup</p>
          <p className="mt-3 text-xl font-medium text-[#60774c]">
            {backups[0]
              ? date(backups[0].createdAt, data.settings.timezone)
              : "No backup yet"}
          </p>
          <Link
            href="/admin/settings"
            className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#677459]"
          >
            Backup preferences <ChevronRight size={12} />
          </Link>
        </Card>
      </div>
      <Card className="overflow-hidden">
        {loading ? (
          <div
            role="status"
            className="flex justify-center gap-2 p-12 text-sm text-[#6c765f]"
          >
            <LoaderCircle size={18} className="animate-spin" />
            Loading snapshots…
          </div>
        ) : backups.length ? (
          <div className="divide-y divide-[#edf1e5]">
            {backups.map((backup, index) => (
              <div
                key={backup.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-5"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f1f5ea] text-[#68745b]">
                    <Archive size={20} strokeWidth={1.5} />
                  </span>
                  <div>
                    <p className="text-xs font-medium text-[#637b4e]">
                      {date(backup.createdAt, data.settings.timezone)}{" "}
                      {index === 0 && (
                        <span className="ml-2">
                          <Badge tone="green">Latest</Badge>
                        </span>
                      )}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[#6e7664]">
                      {backup.label.replaceAll("-", " ")} ·{" "}
                      {Math.max(1, Math.round(backup.sizeBytes / 1024))} KB
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <a
                    download
                    href={`/api/admin/backups/${backup.id}/download`}
                    className={secondaryClass}
                  >
                    <ArrowDownToLine size={14} />
                    Download
                  </a>
                  <button
                    className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs text-[#81704e]"
                    onClick={() => {
                      setSelected(backup);
                      setConfirmation("");
                      setError("");
                    }}
                  >
                    <RotateCcw size={13} />
                    Restore
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Archive}
            title="Your first safety net"
            description="Create a backup now, or let your scheduled snapshots take care of it."
          />
        )}
      </Card>
      {selected && (
        <Modal
          title="Restore this snapshot?"
          description="Review the snapshot carefully before replacing your current event information."
          close={() => !busy && setSelected(null)}
        >
          <form onSubmit={restore} className="space-y-5">
            <div className="rounded-xl bg-[#f6f3e9] p-4">
              <p className="text-sm font-medium text-[#83724a]">
                {date(selected.createdAt, data.settings.timezone)}
              </p>
              <p className="mt-1 text-xs text-[#7e7055]">
                {selected.label.replaceAll("-", " ")}
              </p>
            </div>
            <p className="text-xs leading-relaxed text-[#6b745f]">
              This restores all guests, tables, arrivals, accounts and settings
              from the snapshot. A backup of the current event is saved first.
              Everyone will be signed out and must sign in again to refresh
              their devices.
            </p>
            {error && (
              <p role="alert" className="text-sm text-[#976651]">
                {error}
              </p>
            )}
            <Field label="Type RESTORE to confirm">
              <input
                autoFocus
                autoComplete="off"
                className={inputClass}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="RESTORE"
              />
            </Field>
            <div className="flex justify-end gap-2">
              <button
                disabled={busy}
                type="button"
                className={secondaryClass}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
              <button
                disabled={busy || confirmation !== "RESTORE"}
                type="submit"
                className={`${primaryClass} !bg-[#9a7256]`}
              >
                {busy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <RotateCcw size={15} />
                )}
                {busy ? "Restoring…" : "Restore snapshot"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Audit({ data, notice }: AdminProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    actor: "",
    action: "",
    guest: "",
    from: "",
    to: "",
  });
  const [applied, setApplied] = useState("");
  const load = useCallback(
    async (query: string) => {
      setLoading(true);
      try {
        setEntries(
          await request<AuditEntry[]>(
            `/api/admin/audit${query ? `?${query}` : ""}`,
          ),
        );
        setApplied(query);
        setPage(1);
      } catch (failure) {
        notice(errorMessage(failure), true);
      } finally {
        setLoading(false);
      }
    },
    [notice],
  );
  useEffect(() => {
    void load("");
  }, [load]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams(
      Object.entries(filters).filter(([, value]) => !!value),
    ).toString();
    void load(query);
  }
  const actions = [...new Set(entries.map((entry) => entry.action))].sort();
  return (
    <>
      <PageHeader
        eyebrow="Clarity in every detail"
        title="Activity & audit"
        description="A transparent record of the work behind your celebration."
      >
        <a
          download
          href={`/api/admin/export/audit?format=csv${applied ? `&${applied}` : ""}`}
          className={secondaryClass}
        >
          <ArrowDownToLine size={15} />
          Export filtered CSV
        </a>
      </PageHeader>
      <Card className="mb-5 p-5">
        <form onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Field label="Team member">
              <Select
                value={filters.actor}
                onChange={(event) =>
                  setFilters({ ...filters, actor: event.target.value })
                }
              >
                <option value="">Everyone</option>
                <option value="SYSTEM">System</option>
                {data.users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Action">
              <Select
                value={filters.action}
                onChange={(event) =>
                  setFilters({ ...filters, action: event.target.value })
                }
              >
                <option value="">All actions</option>
                {actions.map((action) => (
                  <option key={action} value={action}>
                    {action.toLowerCase().replaceAll("_", " ")}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Guest">
              <Select
                value={filters.guest}
                onChange={(event) =>
                  setFilters({ ...filters, guest: event.target.value })
                }
              >
                <option value="">All guests</option>
                {data.guests.map((guest) => (
                  <option key={guest.id} value={guest.id}>
                    {guest.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From date">
              <input
                aria-label="Audit from date"
                type="date"
                value={filters.from}
                onChange={(event) =>
                  setFilters({ ...filters, from: event.target.value })
                }
                className={inputClass}
              />
            </Field>
            <Field label="To date">
              <input
                aria-label="Audit to date"
                type="date"
                min={filters.from || undefined}
                value={filters.to}
                onChange={(event) =>
                  setFilters({ ...filters, to: event.target.value })
                }
                className={inputClass}
              />
            </Field>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              className={secondaryClass}
              onClick={() => {
                setFilters({
                  actor: "",
                  action: "",
                  guest: "",
                  from: "",
                  to: "",
                });
                void load("");
              }}
            >
              Clear filters
            </button>
            <button className={primaryClass} disabled={loading}>
              <Search size={14} />
              Apply filters
            </button>
          </div>
        </form>
      </Card>
      <Card className="overflow-hidden">
        {loading ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 p-12 text-sm text-[#6b775d]"
          >
            <LoaderCircle size={18} className="animate-spin" />
            Loading activity…
          </div>
        ) : entries.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#eaf0e0] bg-[#f8faf5] text-[10px] text-[#6c7661]">
                <tr>
                  {["WHEN", "WHO", "ACTION", "DETAILS"].map((title) => (
                    <th key={title} className="px-5 py-3 font-medium">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.slice((page - 1) * 15, page * 15).map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-[#edf2e6] last:border-0"
                  >
                    <td className="whitespace-nowrap px-5 py-4 text-[#6b765f]">
                      {date(entry.timestamp, data.settings.timezone)}
                    </td>
                    <td className="px-5 py-4 font-medium text-[#637752]">
                      {data.users.find((user) => user.id === entry.actorUserId)
                        ?.name ??
                        (entry.actorUserId === "SYSTEM"
                          ? "System"
                          : "Unknown account")}
                    </td>
                    <td className="px-5 py-4">
                      <Badge
                        tone={
                          entry.action.includes("REVERSE") ||
                          entry.action.includes("FAIL")
                            ? "gold"
                            : "neutral"
                        }
                      >
                        {entry.action.toLowerCase().replaceAll("_", " ")}
                      </Badge>
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-[#697958]">
                        {entry.entityType === "guest" ? (
                          <Link href={`/admin/guests/${entry.entityId}`}>
                            {data.guests.find(
                              (guest) => guest.id === entry.entityId,
                            )?.name ?? entry.entityId}
                          </Link>
                        ) : (
                          `${entry.entityType}${entry.entityId ? ` · ${entry.entityId}` : ""}`
                        )}
                      </p>
                      {Object.keys(entry.metadata).length > 0 && (
                        <details className="mt-2 max-w-xs text-[10px] text-[#6c7462]">
                          <summary className="min-h-6 cursor-pointer">
                            View details
                          </summary>
                          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-[#f5f8ef] p-3 font-mono leading-relaxed">
                            {JSON.stringify(entry.metadata, null, 2)}
                          </pre>
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={History}
            title="No activity matches these filters"
            description="Try a wider date range or choose another team member."
          />
        )}
        <Pagination page={page} setPage={setPage} total={entries.length} />
      </Card>
    </>
  );
}

export function SettingsPanel({ data, reload, notice }: AdminProps) {
  const [saving, setSaving] = useState(false);
  const [accent, setAccent] = useState(data.settings.accentColor);
  const [monogram, setMonogram] = useState(data.settings.monogram);
  const [coupleNames, setCoupleNames] = useState(data.settings.coupleNames);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const form = new FormData(event.currentTarget);
    const body: Partial<Settings> = {
      eventName: formText(form, "eventName"),
      coupleNames,
      monogram,
      accentColor: accent,
      welcomeMessage: formText(form, "welcomeMessage"),
      eventDate: formText(form, "eventDate"),
      timezone: formText(form, "timezone"),
      backupIntervalMinutes: Number(form.get("backupIntervalMinutes")),
      backupRetentionCount: Number(form.get("backupRetentionCount")),
      allowPartialPartyCheckIn: form.has("allowPartialPartyCheckIn"),
      allowUsherCheckInReversal: form.has("allowUsherCheckInReversal"),
      requireReversalReason: form.has("requireReversalReason"),
      allowAdminOverCapacity: form.has("allowAdminOverCapacity"),
      showPhoneToUshers: form.has("showPhoneToUshers"),
      showNotes: form.has("showNotes"),
    };
    try {
      await request("/api/admin/settings", "PATCH", body);
      await reload();
      notice(
        "Your event preferences have been saved. Ushers can refresh their guest list for the latest changes.",
      );
    } catch (failure) {
      notice(errorMessage(failure), true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeader
        eyebrow="The details that make it yours"
        title="Event settings"
        description="A personal touch, with practical preferences for your welcome team."
      />
      <form
        onSubmit={submit}
        className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]"
      >
        <div className="space-y-5">
          <Card className="p-6">
            <h2 className="mb-1 text-sm font-semibold text-[#5f784b]">
              Your celebration
            </h2>
            <p className="mb-6 text-xs text-[#697460]">
              These details appear throughout the welcome experience.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Event name">
                <input
                  name="eventName"
                  required
                  maxLength={120}
                  defaultValue={data.settings.eventName}
                  className={inputClass}
                />
              </Field>
              <Field label="Couple names">
                <input
                  name="coupleNames"
                  maxLength={120}
                  value={coupleNames}
                  onChange={(event) => setCoupleNames(event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Event date">
                <input
                  name="eventDate"
                  type="date"
                  required
                  defaultValue={data.settings.eventDate}
                  className={inputClass}
                />
              </Field>
              <Field
                label="Time zone"
                hint="Use an IANA zone, e.g. Africa/Kampala."
              >
                <input
                  name="timezone"
                  required
                  maxLength={80}
                  defaultValue={data.settings.timezone}
                  className={inputClass}
                  list="event-timezones"
                />
                <datalist id="event-timezones">
                  {[
                    "Africa/Kampala",
                    "Africa/Nairobi",
                    "Africa/Johannesburg",
                    "Europe/London",
                    "America/New_York",
                    "Asia/Dubai",
                    "UTC",
                  ].map((zone) => (
                    <option key={zone}>{zone}</option>
                  ))}
                </datalist>
              </Field>
              <Field label="Monogram">
                <input
                  name="monogram"
                  maxLength={12}
                  value={monogram}
                  onChange={(event) => setMonogram(event.target.value)}
                  className={inputClass}
                  placeholder="A&O"
                />
              </Field>
              <Field label="Accent color">
                <span className="flex gap-2">
                  <input
                    aria-label="Pick accent color"
                    type="color"
                    className="h-12 w-14 cursor-pointer rounded-xl border border-[#dde3d9] bg-white p-1.5"
                    value={accent}
                    onChange={(event) => setAccent(event.target.value)}
                  />
                  <input
                    aria-label="Accent hex color"
                    required
                    pattern="#[0-9a-fA-F]{6}"
                    maxLength={7}
                    value={accent}
                    onChange={(event) => setAccent(event.target.value)}
                    className={inputClass}
                  />
                </span>
              </Field>
              <Field label="Welcome message" className="sm:col-span-2">
                <textarea
                  name="welcomeMessage"
                  maxLength={250}
                  rows={2}
                  defaultValue={data.settings.welcomeMessage}
                  className={`${inputClass} h-auto py-3`}
                />
              </Field>
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="mb-1 text-sm font-semibold text-[#5f784b]">
              A smooth arrival
            </h2>
            <p className="mb-5 text-xs text-[#697460]">
              Set the check-in rules that work for your event.
            </p>
            <div className="divide-y divide-[#ebf0e2]">
              <Toggle
                name="allowPartialPartyCheckIn"
                label="Allow parties to arrive separately"
                description="Check in part of a family or group, then welcome the rest later."
                defaultChecked={data.settings.allowPartialPartyCheckIn}
              />
              <Toggle
                name="allowUsherCheckInReversal"
                label="Let ushers reverse a check-in"
                description="Ushers can correct arrivals when needed. Admins always have this access."
                defaultChecked={data.settings.allowUsherCheckInReversal}
              />
              <Toggle
                name="requireReversalReason"
                label="Require a reason for reversals"
                description="Keep a clear explanation alongside every correction."
                defaultChecked={data.settings.requireReversalReason}
              />
              <Toggle
                name="allowAdminOverCapacity"
                label="Allow admin party-size overrides"
                description="Administrators can explicitly admit more guests than an invitation reserves."
                defaultChecked={data.settings.allowAdminOverCapacity}
              />
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="mb-1 text-sm font-semibold text-[#5f784b]">
              What your ushers see
            </h2>
            <p className="mb-5 text-xs text-[#697460]">
              Choose what is included in their guest directory and offline
              cache.
            </p>
            <div className="divide-y divide-[#ebf0e2]">
              <Toggle
                name="showPhoneToUshers"
                label="Guest phone numbers"
                description="Let ushers search by phone as well as by name."
                defaultChecked={data.settings.showPhoneToUshers}
              />
              <Toggle
                name="showNotes"
                label="Welcome team notes"
                description="Show the helpful details saved on each invitation."
                defaultChecked={data.settings.showNotes}
              />
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="mb-1 text-sm font-semibold text-[#5f784b]">
              Automatic backups
            </h2>
            <p className="mb-5 text-xs text-[#697460]">
              Small, regular snapshots of everything that matters.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Backup interval (minutes)">
                <input
                  required
                  name="backupIntervalMinutes"
                  type="number"
                  min={1}
                  max={1440}
                  defaultValue={data.settings.backupIntervalMinutes}
                  className={inputClass}
                />
              </Field>
              <Field label="Snapshots to keep">
                <input
                  required
                  name="backupRetentionCount"
                  type="number"
                  min={2}
                  max={1000}
                  defaultValue={data.settings.backupRetentionCount}
                  className={inputClass}
                />
              </Field>
            </div>
          </Card>
          <div className="flex items-center justify-end gap-3 pb-5">
            <SaveButton saving={saving}>Save preferences</SaveButton>
          </div>
        </div>
        <div className="space-y-5 lg:sticky lg:top-6">
          <Card className="p-6 text-center">
            <p className="text-[10px] font-medium uppercase tracking-[.2em] text-[#6d7661]">
              A little preview
            </p>
            <div
              className={`mx-auto mb-5 mt-8 flex h-20 w-20 items-center justify-center break-all rounded-full border border-[#dfe8d4] bg-[#f3f7ed] p-2 font-display ${monogram.length > 6 ? "text-sm" : monogram.length > 3 ? "text-lg" : "text-2xl"}`}
              style={{
                color: /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "#31584e",
              }}
            >
              {monogram || "♥"}
            </div>
            <h2 className="font-display text-2xl text-[#647b50]">
              {coupleNames || "Your celebration"}
            </h2>
            <p className="mt-3 text-xs leading-relaxed text-[#6d7660]">
              A warm welcome.
              <br />A beautiful beginning.
            </p>
            <span className="mx-auto mb-3 mt-7 block h-px w-12 bg-[#dce5d0]" />
            <Heart size={13} className="mx-auto text-[#6c765f]" />
          </Card>
          <div className="flex gap-3 rounded-xl border border-[#e5ebdc] bg-[#f1f6e9] p-4 text-xs leading-relaxed text-[#6a785c]">
            <RefreshCw size={17} className="mt-0.5 shrink-0" />
            After saving, ask the team to refresh their guest lists so everyone
            sees the same details.
          </div>
        </div>
      </form>
    </>
  );
}

type Health = {
  valid: boolean;
  guests: number;
  expectedAttendees: number;
  activeUsers: number;
  activeAdmins: number;
  unassignedGuests: number;
  overCapacityTables: number;
  lastBackup: BackupInfo | null;
  datasetVersion: number;
  writeTest: boolean;
};
export function System({ data }: AdminProps) {
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setHealth(await request<Health>("/api/admin/system"));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const ready =
    !!health &&
    health.valid &&
    health.writeTest &&
    health.activeAdmins > 0 &&
    health.unassignedGuests === 0 &&
    health.overCapacityTables === 0 &&
    !!health.lastBackup;
  const checks: {
    icon: LucideIcon;
    label: string;
    detail: string;
    value: string;
    okay: boolean;
    href?: string;
  }[] = health
    ? [
        {
          icon: FileCheck2,
          label: "Guest directory & table data",
          detail: `${number(health.guests)} active invitations · ${number(health.expectedAttendees)} expected guests`,
          value: health.valid ? "Valid" : "Needs attention",
          okay: health.valid,
        },
        {
          icon: Users,
          label: "Welcome team",
          detail: `${health.activeUsers} active accounts · ${health.activeAdmins} administrators`,
          value: health.activeAdmins > 0 ? "Ready" : "Needs an admin",
          okay: health.activeAdmins > 0,
          href: "/admin/users",
        },
        {
          icon: ClipboardCheck,
          label: "Every guest has a place",
          detail: `${health.unassignedGuests} invitations without an active table`,
          value: health.unassignedGuests === 0 ? "All assigned" : "Review",
          okay: health.unassignedGuests === 0,
          href: "/admin/guests",
        },
        {
          icon: CheckCheck,
          label: "Table capacity",
          detail: `${health.overCapacityTables} tables over their seat allocation`,
          value:
            health.overCapacityTables === 0 ? "All within capacity" : "Review",
          okay: health.overCapacityTables === 0,
          href: "/admin/tables",
        },
        {
          icon: Archive,
          label: "Latest verified backup",
          detail: health.lastBackup
            ? date(health.lastBackup.createdAt, data.settings.timezone)
            : "Create a snapshot before guests arrive",
          value: health.lastBackup ? "Saved" : "Create backup",
          okay: !!health.lastBackup,
          href: "/admin/backups",
        },
        {
          icon: RefreshCw,
          label: "Guest directory version",
          detail: `Version ${health.datasetVersion} · Ask ushers to refresh their phones`,
          value: "Available",
          okay: true,
        },
        {
          icon: Database,
          label: "Datastore read & write test",
          detail: "Checked storage access and validated all guest references",
          value: health.writeTest ? "Passed" : "Failed",
          okay: health.writeTest,
        },
      ]
    : [];
  return (
    <>
      <PageHeader
        eyebrow="Before the first hello"
        title="Event readiness"
        description="A final little check, so you can focus on the celebration."
      >
        <button
          className={secondaryClass}
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          {loading ? "Checking…" : "Run checks again"}
        </button>
      </PageHeader>
      {error && (
        <div
          role="alert"
          className="mb-5 flex gap-3 rounded-xl border border-[#ecd7cb] bg-[#fff5ed] p-5 text-sm text-[#906751]"
        >
          <AlertTriangle size={19} className="shrink-0" />
          {error}
        </div>
      )}
      {loading && !health ? (
        <Card>
          <div
            role="status"
            className="flex items-center justify-center gap-3 p-16 text-sm text-[#67745b]"
          >
            <LoaderCircle size={20} className="animate-spin" />
            Checking the details…
          </div>
        </Card>
      ) : (
        health && (
          <>
            <div
              className={`mb-6 flex items-start gap-4 rounded-2xl border p-6 ${ready ? "border-[#dce7d0] bg-[#edf5e4]" : "border-[#e9dfc8] bg-[#fbf7ed]"}`}
            >
              <span
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${ready ? "bg-[#dfedcf] text-[#61774b]" : "bg-[#f0e8d4] text-[#806f4a]"}`}
              >
                {ready ? (
                  <ShieldCheck size={24} strokeWidth={1.5} />
                ) : (
                  <ClipboardCheck size={24} strokeWidth={1.5} />
                )}
              </span>
              <div>
                <h2
                  className={`font-display text-2xl ${ready ? "text-[#5f7749]" : "text-[#7f6f49]"}`}
                >
                  {ready
                    ? "Ready for a beautiful welcome"
                    : "A few details to take care of"}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#6a7460]">
                  {ready
                    ? "Your event checks are looking good. Make sure every usher has refreshed their guest list before arrivals begin."
                    : "Review the highlighted checks below, then run them again before your guests arrive."}
                </p>
              </div>
            </div>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
              <Card className="overflow-hidden">
                <div className="divide-y divide-[#edf2e4]">
                  {checks.map((check) => (
                    <div
                      key={check.label}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-5"
                    >
                      <div className="flex items-center gap-3">
                        <check.icon
                          size={19}
                          strokeWidth={1.5}
                          className={
                            check.okay ? "text-[#67785a]" : "text-[#837150]"
                          }
                        />
                        <div>
                          <h3 className="text-xs font-medium text-[#637953]">
                            {check.label}
                          </h3>
                          <p className="mt-1 text-[11px] text-[#6a7461]">
                            {check.detail}
                          </p>
                        </div>
                      </div>
                      {check.href ? (
                        <Link href={check.href}>
                          <Badge tone={check.okay ? "green" : "gold"}>
                            {check.okay ? (
                              <Check size={11} />
                            ) : (
                              <AlertTriangle size={11} />
                            )}
                            {check.value}
                            <ChevronRight size={11} />
                          </Badge>
                        </Link>
                      ) : (
                        <Badge tone={check.okay ? "green" : "gold"}>
                          <Check size={11} />
                          {check.value}
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="h-fit p-6">
                <h2 className="mb-5 text-sm font-medium text-[#627753]">
                  Your event-day rhythm
                </h2>
                <ol className="space-y-5">
                  {[
                    "Check the final guest list and table arrangements.",
                    "Create a fresh backup before the doors open.",
                    "Ask each usher to sign in and refresh their guest list.",
                    "Check in one test guest, then reverse the arrival.",
                    "Take a breath. You’re ready to welcome everyone.",
                  ].map((item, index) => (
                    <li
                      key={item}
                      className="flex gap-3 text-xs leading-relaxed text-[#6b7661]"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f5e8] text-[10px] text-[#647654]">
                        {index + 1}
                      </span>
                      {item}
                    </li>
                  ))}
                </ol>
                <Link href="/usher" className={`${secondaryClass} mt-6 w-full`}>
                  Open usher view <ArrowRight size={14} />
                </Link>
              </Card>
            </div>
          </>
        )
      )}
    </>
  );
}
