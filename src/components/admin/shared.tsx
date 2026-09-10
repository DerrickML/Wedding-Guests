"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  LoaderCircle,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  getGuestState,
  type Guest,
  type Table,
  type CheckIn,
  type Settings,
  type AuditEntry,
} from "@/lib/data/schemas";
import type { SafeUser } from "@/lib/client-types";

export type { SafeUser } from "@/lib/client-types";
export type Overview = {
  guests: Guest[];
  tables: Table[];
  users: SafeUser[];
  checkins: CheckIn[];
  settings: Settings;
  version: string | number;
  stats?: Record<string, unknown>;
};
export type Notice = { text: string; error?: boolean } | null;
export type AdminProps = {
  data: Overview;
  reload: () => Promise<void>;
  notice: (text: string, error?: boolean) => void;
};
export type { Guest, Table, CheckIn, Settings, AuditEntry };
export { getGuestState };

export const inputClass =
  "h-12 w-full rounded-xl border border-[#dde3d9] bg-white px-3.5 text-sm text-[#263c32] outline-none transition placeholder:text-[#6e736b] focus:border-[#547c5e] focus:ring-4 focus:ring-[#e8efe5] disabled:bg-[#f4f5f1]";
export const primaryClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#244d3c] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#173d2d] disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#dde3d9] bg-white px-4 py-2.5 text-sm font-medium text-[#3b4a3e] transition hover:bg-[#f2f5ee] disabled:opacity-50";

export async function request<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body && !form ? { "Content-Type": "application/json" } : undefined,
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
    cache: "no-store",
  });
  const payload = await response.json();
  if (!response.ok)
    throw new Error(payload.error || "Something went wrong. Please try again.");
  return payload.data as T;
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
export function number(value: number) {
  return new Intl.NumberFormat().format(value);
}
export function time(value?: string | null, timezone?: string) {
  return value
    ? new Date(value).toLocaleTimeString("en-GB", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: timezone,
      })
    : "—";
}
export function date(value?: string | null, timezone?: string) {
  return value
    ? new Date(value).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: timezone,
      })
    : "—";
}
export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}
export function formText(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}
export function guestState(data: Overview, guest: Guest) {
  return getGuestState(data.checkins, guest.id);
}
export function tableFor(data: Overview, guest: Guest) {
  return data.tables.find((table) => table.id === guest.tableId);
}

export function PageHeader({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
      <div>
        {eyebrow && (
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[.2em] text-[#707668]">
            {eyebrow}
          </p>
        )}
        <h1 className="font-display text-[32px] leading-tight tracking-[-.035em] text-[#243e30] sm:text-[38px]">
          {title}
        </h1>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-[#6d7368]">
            {description}
          </p>
        )}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2.5">{children}</div>
      )}
    </div>
  );
}
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-[#e3e8dd] bg-white ${className}`}
    >
      {children}
    </section>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "green" | "gold" | "red" | "neutral";
}) {
  const colors = {
    green: "bg-[#ecf3e8] text-[#4b754c]",
    gold: "bg-[#f7f1df] text-[#87703a]",
    red: "bg-[#fcf0ec] text-[#ae594d]",
    neutral: "bg-[#f1f3ee] text-[#6a7465]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${colors[tone]}`}
    >
      {children}
    </span>
  );
}
export function Avatar({
  name,
  size = "normal",
}: {
  name: string;
  size?: "normal" | "large";
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#edf1e7] font-medium text-[#5d7357] ${size === "large" ? "h-16 w-16 text-xl" : "h-9 w-9 text-[11px]"}`}
    >
      {initials(name)}
    </span>
  );
}
export function NoticeBanner({
  notice,
  clear,
}: {
  notice: Notice;
  clear: () => void;
}) {
  return notice ? (
    <div
      role={notice.error ? "alert" : "status"}
      className={`mb-5 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${notice.error ? "border-[#efcec6] bg-[#fff4ef] text-[#9c4b3e]" : "border-[#d5e2cb] bg-[#eff6e9] text-[#466a3a]"}`}
    >
      {notice.error ? (
        <AlertCircle size={18} className="mt-0.5 shrink-0" />
      ) : (
        <Check size={18} className="mt-0.5 shrink-0" />
      )}
      <span className="flex-1">{notice.text}</span>
      <button
        onClick={clear}
        aria-label="Dismiss notification"
        className="-my-2 -mr-2 flex h-9 w-9 items-center justify-center rounded-lg hover:bg-black/5"
      >
        <X size={16} />
      </button>
    </div>
  ) : null;
}
export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f1f4ec] text-[#6a785e]">
        <Icon size={25} strokeWidth={1.5} />
      </span>
      <h3 className="font-display text-xl text-[#354b36]">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#6a7363]">
        {description}
      </p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}
export function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  const hintId = useId();
  const controls = Children.map(children, (child) => {
    if (
      !isValidElement<{ "aria-label"?: string; "aria-describedby"?: string }>(
        child,
      )
    )
      return child;
    const isControl =
      child.type === Select ||
      (typeof child.type === "string" &&
        ["input", "select", "textarea"].includes(child.type));
    return isControl
      ? cloneElement(child, {
          "aria-label": child.props["aria-label"] || label,
          ...(hint ? { "aria-describedby": hintId } : {}),
        })
      : child;
  });
  return (
    <label className={`block ${className}`}>
      <span className="mb-2 block text-xs font-medium text-[#465443]">
        {label}
      </span>
      {controls}
      {hint && (
        <span
          id={hintId}
          className="mt-1.5 block text-xs leading-relaxed text-[#6e7667]"
        >
          {hint}
        </span>
      )}
    </label>
  );
}
export function Select({
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select
        {...props}
        className={`${inputClass} appearance-none pr-9 ${props.className || ""}`}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        size={14}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#69755e]"
      />
    </span>
  );
}
export function Toggle({
  label,
  description,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  description?: string;
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium text-[#40503a]">
          {label}
        </span>
        {description && (
          <span className="mt-1 block text-xs leading-relaxed text-[#6e7568]">
            {description}
          </span>
        )}
      </span>
      <span className="relative shrink-0">
        <input {...props} type="checkbox" className="peer sr-only" />
        <span className="block h-6 w-11 rounded-full bg-[#dce2d6] transition peer-checked:bg-[#56784a] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-[#3e6145]" />
        <span className="absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}
export function Modal({
  title,
  description,
  close,
  children,
  wide = false,
}: {
  title: string;
  description?: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={close}
      className={`fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-[22px] border border-[#dfe5d9] bg-[#fff] p-0 text-[#34482f] shadow-2xl backdrop:bg-[#17251d]/45 backdrop:backdrop-blur-sm ${wide ? "max-w-3xl" : "max-w-lg"}`}
    >
      <div className="flex items-start justify-between gap-4 border-b border-[#e8ece2] px-6 py-5">
        <div>
          <h2 id={titleId} className="font-display text-2xl">
            {title}
          </h2>
          {description && (
            <p className="mt-1.5 text-xs leading-relaxed text-[#6e7767]">
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-[#f1f4ec]"
          onClick={close}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}
export function SaveButton({
  saving,
  children = "Save changes",
}: {
  saving: boolean;
  children?: ReactNode;
}) {
  return (
    <button className={primaryClass} disabled={saving} type="submit">
      {saving && <LoaderCircle size={16} className="animate-spin" />}
      {saving ? "Saving…" : children}
    </button>
  );
}
export function Pagination({
  page,
  setPage,
  total,
  size = 15,
}: {
  page: number;
  setPage: (value: number) => void;
  total: number;
  size?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0e8] px-5 py-4 text-xs text-[#6f7768]">
      <span>
        {total === 0
          ? "No records"
          : `${(page - 1) * size + 1}–${Math.min(page * size, total)} of ${number(total)} records`}
      </span>
      <div className="flex items-center gap-2">
        <button
          className="min-h-10 rounded-lg border border-[#e5e9df] px-3 hover:bg-[#f4f6f0] disabled:opacity-40"
          onClick={() => setPage(page - 1)}
          disabled={page <= 1}
        >
          Previous
        </button>
        <span className="px-1">
          {page} / {pages}
        </span>
        <button
          className="min-h-10 rounded-lg border border-[#e5e9df] px-3 hover:bg-[#f4f6f0] disabled:opacity-40"
          onClick={() => setPage(page + 1)}
          disabled={page >= pages}
        >
          Next
        </button>
      </div>
    </div>
  );
}
