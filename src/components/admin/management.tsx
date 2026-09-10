"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Armchair,
  Check,
  CheckCheck,
  Clock3,
  DoorOpen,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  AlertTriangle,
} from "lucide-react";
import {
  Avatar,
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
  getGuestState,
  guestState,
  inputClass,
  number,
  primaryClass,
  request,
  secondaryClass,
  tableFor,
  type AdminProps,
  type Guest,
  type Table,
  type SafeUser,
  type CheckIn,
} from "./shared";

export function GuestEditor({
  data,
  reload,
  notice,
  guest,
  close,
}: AdminProps & { guest?: Guest; close: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = {
      name: formText(form, "name"),
      aliases: formText(form, "aliases")
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
      phone: formText(form, "phone"),
      tableId: formText(form, "tableId"),
      partySize: Number(form.get("partySize")),
      category: formText(form, "category"),
      vip: form.has("vip"),
      notes: formText(form, "notes"),
      active: form.has("active"),
    };
    try {
      await request(
        `/api/admin/guests${guest ? `/${guest.id}` : ""}`,
        guest ? "PATCH" : "POST",
        body,
      );
      await reload();
      notice(
        guest
          ? "Guest details updated. Ushers can refresh to see the changes."
          : "Your guest has been added to the celebration.",
      );
      close();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      title={guest ? "Edit guest" : "A place at the celebration"}
      description={
        guest
          ? "Keep the welcome team up to date with the latest details."
          : "Add an invitation and give your guest a warm welcome."
      }
      close={close}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-[#fff0eb] p-3 text-sm text-[#a45344]"
          >
            {error}
          </p>
        )}
        <Field label="Guest name">
          <input
            autoFocus
            name="name"
            required
            minLength={2}
            maxLength={160}
            defaultValue={guest?.name}
            placeholder="e.g. Florence Bennett"
            className={inputClass}
          />
        </Field>
        <Field
          label="Other names & aliases"
          hint="Separate with commas. Include family names, nicknames or titles."
        >
          <input
            name="aliases"
            defaultValue={guest?.aliases.join(", ")}
            placeholder="e.g. The Bennetts, Auntie Flo"
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Table">
            <Select name="tableId" required defaultValue={guest?.tableId ?? ""}>
              <option value="" disabled>
                Assign a table
              </option>
              {data.tables
                .filter((table) => table.active || table.id === guest?.tableId)
                .map((table) => (
                  <option key={table.id} value={table.id}>
                    Table {table.number}
                    {table.name ? ` · ${table.name}` : ""}
                    {!table.active ? " (inactive)" : ""}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Party size">
            <input
              name="partySize"
              type="number"
              required
              min={Math.max(1, guest ? guestState(data, guest).arrived : 1)}
              max={100}
              defaultValue={guest?.partySize ?? 1}
              className={inputClass}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category / side">
            <input
              name="category"
              defaultValue={guest?.category}
              placeholder="e.g. Family of the bride"
              list="guest-categories"
              maxLength={100}
              className={inputClass}
            />
            <datalist id="guest-categories">
              {[
                ...new Set(
                  data.guests.map((item) => item.category).filter(Boolean),
                ),
              ].map((category) => (
                <option key={category}>{category}</option>
              ))}
            </datalist>
          </Field>
          <Field label="Phone (optional)">
            <input
              name="phone"
              type="tel"
              defaultValue={guest?.phone}
              maxLength={40}
              className={inputClass}
              placeholder="Phone number"
            />
          </Field>
        </div>
        <Field label="Welcome team notes">
          <textarea
            name="notes"
            defaultValue={guest?.notes}
            maxLength={2000}
            rows={3}
            className={`${inputClass} h-auto py-3`}
            placeholder="Anything that will make their arrival easier…"
          />
        </Field>
        <div className="rounded-xl bg-[#f8faf5] px-4 py-2">
          <Toggle
            name="vip"
            label="VIP guest"
            description="Give the welcome team a little extra context."
            defaultChecked={guest?.vip}
          />
          <Toggle
            name="active"
            label="Active invitation"
            description="Inactive invitations stay in your records."
            defaultChecked={guest?.active ?? true}
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-[#e9eee1] pt-4">
          <button type="button" onClick={close} className={secondaryClass}>
            Cancel
          </button>
          <SaveButton saving={saving}>
            {guest ? "Save guest" : "Add guest"}
          </SaveButton>
        </div>
      </form>
    </Modal>
  );
}

export function Guests({
  data,
  reload,
  notice,
  initialAdd = false,
  initialTable = "",
}: AdminProps & { initialAdd?: boolean; initialTable?: string }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("");
  const [table, setTable] = useState(initialTable);
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Guest | "new" | null>(
    initialAdd ? "new" : null,
  );
  const states = useMemo(
    () =>
      new Map(
        data.guests.map((guest) => [
          guest.id,
          getGuestState(data.checkins, guest.id),
        ]),
      ),
    [data],
  );
  const filtered = data.guests.filter((guest) => {
    const arrived = states.get(guest.id)?.arrived ?? 0;
    const text =
      `${guest.name} ${guest.aliases.join(" ")} ${guest.phone} ${guest.category}`.toLowerCase();
    return (
      text.includes(query.trim().toLowerCase()) &&
      (!category || guest.category === category) &&
      (!table || guest.tableId === table) &&
      (status === "all" ||
        (status === "arrived" && arrived > 0 && guest.active) ||
        (status === "waiting" && arrived < guest.partySize && guest.active) ||
        (status === "vip" && guest.vip && guest.active) ||
        (status === "inactive" && !guest.active))
    );
  });
  const reset = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };
  return (
    <>
      <PageHeader
        eyebrow="Everyone has a place"
        title="Guest list"
        description={`${number(data.guests.filter((guest) => guest.active).length)} active invitations. One unforgettable celebration.`}
      >
        <Link href="/admin/import" className={secondaryClass}>
          <ArrowDownToLine size={15} /> Import guests
        </Link>
        <button onClick={() => setEditor("new")} className={primaryClass}>
          <Plus size={16} /> Add guest
        </button>
      </PageHeader>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e9eee1] px-5 pt-5">
          <div className="flex max-w-full gap-4 overflow-x-auto">
            {[
              { id: "all", label: "All guests" },
              { id: "arrived", label: "Arrived" },
              { id: "waiting", label: "Yet to arrive" },
              { id: "vip", label: "VIPs" },
              { id: "inactive", label: "Inactive" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => reset(setStatus, tab.id)}
                className={`min-h-11 whitespace-nowrap border-b-2 px-1 pb-3 text-xs font-medium ${status === tab.id ? "border-[#75905f] text-[#506b3e]" : "border-transparent text-[#6d7464] hover:text-[#567343]"}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <a
            download
            href="/api/admin/export/guests?format=csv"
            className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-xs text-[#67765a]"
          >
            <ArrowDownToLine size={13} /> Export CSV
          </a>
        </div>
        <div className="flex flex-wrap gap-3 p-5">
          <div className="relative min-w-[160px] flex-1">
            <Search
              size={17}
              className="pointer-events-none absolute left-3.5 top-3.5 text-[#6b7462]"
            />
            <input
              aria-label="Search guest list"
              value={query}
              onChange={(event) => reset(setQuery, event.target.value)}
              placeholder="Search name, alias or phone…"
              className={`${inputClass} pl-10`}
            />
          </div>
          <Select
            aria-label="Filter by table"
            value={table}
            onChange={(event) => reset(setTable, event.target.value)}
          >
            <option value="">All tables</option>
            {data.tables.map((item) => (
              <option key={item.id} value={item.id}>
                Table {item.number}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter by category"
            value={category}
            onChange={(event) => reset(setCategory, event.target.value)}
          >
            <option value="">All categories</option>
            {[
              ...new Set(
                data.guests.map((guest) => guest.category).filter(Boolean),
              ),
            ]
              .sort()
              .map((item) => (
                <option key={item}>{item}</option>
              ))}
          </Select>
        </div>
        {filtered.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-[#edf0e7] bg-[#fafbf7] text-[10px] text-[#6d7664]">
                <tr>
                  {["GUEST", "TABLE", "PARTY", "STATUS", ""].map(
                    (heading, index) => (
                      <th
                        key={index}
                        className={`px-5 py-3 font-medium ${index === 4 ? "text-right" : ""}`}
                      >
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.slice((page - 1) * 15, page * 15).map((guest) => {
                  const arrived = states.get(guest.id)?.arrived ?? 0;
                  const assignment = tableFor(data, guest);
                  return (
                    <tr
                      key={guest.id}
                      className="border-b border-[#eef1e8] transition last:border-0 hover:bg-[#fbfcf8]"
                    >
                      <td className="px-5 py-4">
                        <Link
                          href={`/admin/guests/${guest.id}`}
                          className="flex items-center gap-3"
                        >
                          <Avatar name={guest.name} />
                          <span>
                            <span className="block whitespace-nowrap font-medium text-[#41533a]">
                              {guest.name}{" "}
                              {guest.vip && (
                                <Sparkles
                                  size={12}
                                  className="ml-1 inline text-[#817145]"
                                />
                              )}
                            </span>
                            <span className="mt-1 block text-[10px] text-[#6f7567]">
                              {guest.category || "Wedding guest"}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td className="px-5 py-4">
                        <span className="inline-flex min-w-9 justify-center rounded-lg bg-[#f1f5e9] px-2.5 py-1.5 font-display text-sm text-[#687a56]">
                          {assignment?.number ?? "Unassigned"}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-[#6d7563]">
                        {arrived}{" "}
                        <span className="text-[#6d7167]">
                          / {guest.partySize}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <Badge
                          tone={
                            !guest.active
                              ? "neutral"
                              : arrived >= guest.partySize
                                ? "green"
                                : arrived > 0
                                  ? "gold"
                                  : "neutral"
                          }
                        >
                          {!guest.active ? (
                            "Inactive"
                          ) : arrived >= guest.partySize ? (
                            <>
                              <Check size={11} /> Checked in
                            </>
                          ) : arrived > 0 ? (
                            "Partly arrived"
                          ) : (
                            "Yet to arrive"
                          )}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          onClick={() => setEditor(guest)}
                          aria-label={`Edit ${guest.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#69735c] hover:bg-[#edf2e5]"
                        >
                          <Edit3 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Search}
            title="No guests found"
            description="Try another name or adjust your filters."
          >
            <button
              className={secondaryClass}
              onClick={() => {
                setQuery("");
                setStatus("all");
                setCategory("");
                setTable("");
                setPage(1);
              }}
            >
              Clear filters
            </button>
          </EmptyState>
        )}
        <Pagination page={page} setPage={setPage} total={filtered.length} />
      </Card>
      {editor && (
        <GuestEditor
          data={data}
          reload={reload}
          notice={notice}
          guest={editor === "new" ? undefined : editor}
          close={() => setEditor(null)}
        />
      )}
    </>
  );
}

export function ReverseDialog({
  event,
  data,
  reload,
  notice,
  close,
}: AdminProps & { event: CheckIn; close: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const guest = data.guests.find((item) => item.id === event.guestId);
  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const form = new FormData(formEvent.currentTarget);
    setSaving(true);
    try {
      await request(`/api/checkins/${event.id}/reverse`, "POST", {
        reason: formText(form, "reason"),
      });
      await reload();
      notice(
        "Check-in reversed. The invitation is ready for the correct arrival.",
      );
      close();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      title="Reverse this check-in?"
      description="The original arrival stays in the history, with a record of this correction."
      close={close}
    >
      <form onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-3 rounded-xl bg-[#f6f8f1] p-4">
          <Avatar name={guest?.name ?? "Guest"} />
          <div>
            <p className="text-sm font-medium">{guest?.name}</p>
            <p className="mt-1 text-xs text-[#6b7362]">
              {event.partyCheckedIn}{" "}
              {event.partyCheckedIn === 1 ? "guest" : "guests"} ·{" "}
              {date(event.timestamp, data.settings.timezone)}
            </p>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-[#a85343]">
            {error}
          </p>
        )}
        <Field
          label={`Reason for reversal${data.settings.requireReversalReason ? "" : " (optional)"}`}
        >
          <textarea
            autoFocus
            name="reason"
            required={data.settings.requireReversalReason}
            maxLength={1000}
            rows={3}
            className={`${inputClass} h-auto py-3`}
            placeholder="e.g. Selected the wrong guest"
          />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryClass} onClick={close}>
            Keep check-in
          </button>
          <button
            disabled={saving}
            className={`${primaryClass} !bg-[#965b49]`}
            type="submit"
          >
            <RotateCcw size={15} />
            {saving ? "Reversing…" : "Reverse check-in"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function GuestDetail({
  data,
  reload,
  notice,
  guestId,
}: AdminProps & { guestId: string }) {
  const guest = data.guests.find((item) => item.id === guestId);
  const [editing, setEditing] = useState(false);
  const [reversal, setReversal] = useState<CheckIn | null>(null);
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState(1);
  const [override, setOverride] = useState(false);
  if (!guest)
    return (
      <EmptyState
        icon={Users}
        title="Guest not found"
        description="This invitation may have been replaced during an import or restore."
      >
        <Link className={secondaryClass} href="/admin/guests">
          Back to guests
        </Link>
      </EmptyState>
    );
  const table = tableFor(data, guest);
  const state = guestState(data, guest);
  const remaining = Math.max(0, guest.partySize - state.arrived);
  const history = data.checkins
    .filter((item) => item.guestId === guest.id)
    .slice()
    .reverse();
  const reversed = new Set(
    history
      .filter((item) => item.event === "CHECK_IN_REVERSED")
      .map((item) => item.reversesEventId),
  );
  async function checkIn() {
    if (!guest) return;
    setSaving(true);
    try {
      await request("/api/checkins", "POST", {
        guestId: guest.id,
        partyCheckedIn: override
          ? count
          : data.settings.allowPartialPartyCheckIn
            ? Math.min(count, remaining)
            : remaining,
        expectedArrived: state.arrived,
        clientOperationId: crypto.randomUUID(),
        ...(override ? { override: true } : {}),
      });
      await reload();
      setOverride(false);
      notice(`${guest.name} checked in. A lovely celebration awaits.`);
    } catch (failure) {
      notice(errorMessage(failure), true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Link
        href="/admin/guests"
        className="mb-5 inline-flex min-h-10 items-center gap-2 text-xs text-[#6a785d]"
      >
        <ArrowLeft size={14} /> Back to guest list
      </Link>
      <PageHeader
        title={guest.name}
        description={guest.category || "Wedding guest"}
      >
        <button className={secondaryClass} onClick={() => setEditing(true)}>
          <Edit3 size={15} /> Edit guest
        </button>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <Card className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <Avatar name={guest.name} size="large" />
              <div className="flex flex-wrap gap-2">
                {guest.vip && (
                  <Badge tone="gold">
                    <Sparkles size={12} /> VIP guest
                  </Badge>
                )}
                <Badge
                  tone={
                    !guest.active ? "neutral" : remaining ? "gold" : "green"
                  }
                >
                  {!guest.active
                    ? "Inactive invitation"
                    : remaining
                      ? state.arrived
                        ? "Partly arrived"
                        : "Yet to arrive"
                      : "Checked in"}
                </Badge>
              </div>
            </div>
            <dl className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <dt className="text-[10px] font-medium uppercase tracking-wider text-[#6f7667]">
                  Party size
                </dt>
                <dd className="mt-2 flex items-center gap-2 text-sm">
                  <Users size={16} className="text-[#6c785c]" />{" "}
                  {guest.partySize} {guest.partySize === 1 ? "guest" : "guests"}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-medium uppercase tracking-wider text-[#6f7667]">
                  Phone
                </dt>
                <dd className="mt-2 flex items-center gap-2 text-sm">
                  <Phone size={15} className="text-[#6c785c]" />{" "}
                  {guest.phone || "Not provided"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-medium uppercase tracking-wider text-[#6f7667]">
                  Also known as
                </dt>
                <dd className="mt-2 text-sm">
                  {guest.aliases.length
                    ? guest.aliases.join(" · ")
                    : "No additional names"}
                </dd>
              </div>
            </dl>
            {guest.notes && (
              <div className="mt-6 rounded-xl border border-[#e8e6d7] bg-[#faf8ef] p-4">
                <p className="mb-2 flex items-center gap-2 text-[11px] font-medium text-[#7c714e]">
                  <Mail size={13} /> A note for the welcome team
                </p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#79735b]">
                  {guest.notes}
                </p>
              </div>
            )}
          </Card>
          <Card className="p-6">
            <h2 className="mb-5 text-sm font-semibold">Arrival history</h2>
            {history.length ? (
              <div className="space-y-5">
                {history.map((event) => (
                  <div key={event.id} className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${event.event === "CHECK_IN" ? "bg-[#ecf3e6] text-[#63794d]" : "bg-[#f8eee4] text-[#7f6e51]"}`}
                    >
                      {event.event === "CHECK_IN" ? (
                        <Check size={14} />
                      ) : (
                        <RotateCcw size={14} />
                      )}
                    </span>
                    <div className="flex-1">
                      <p className="text-xs font-medium">
                        {event.event === "CHECK_IN"
                          ? `${event.partyCheckedIn} ${event.partyCheckedIn === 1 ? "guest" : "guests"} checked in`
                          : "Check-in reversed"}
                        {reversed.has(event.id) && (
                          <span className="ml-2 text-[#7b715c]">
                            (reversed)
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-[11px] text-[#6e7665]">
                        {date(event.timestamp, data.settings.timezone)} ·{" "}
                        {data.users.find((user) => user.id === event.usherId)
                          ?.name ?? "Welcome team"}{" "}
                        · {event.entrance}
                      </p>
                      {event.reason && (
                        <p className="mt-2 text-xs italic text-[#6e7665]">
                          {event.reason}
                        </p>
                      )}
                    </div>
                    {event.event === "CHECK_IN" && !reversed.has(event.id) && (
                      <button
                        onClick={() => setReversal(event)}
                        className="min-h-10 text-xs text-[#807153]"
                      >
                        Reverse
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-5 text-center text-xs text-[#6d7464]">
                The welcome begins with the first check-in.
              </p>
            )}
          </Card>
        </div>
        <Card className="h-fit overflow-hidden">
          <div className="bg-[#eef3e7] px-6 py-8 text-center">
            <p className="text-[10px] font-medium uppercase tracking-[.25em] text-[#69745d]">
              Your table
            </p>
            <div
              className={`my-3 break-words font-display leading-none text-[#587442] ${(table?.number.length ?? 0) > 10 ? "text-4xl" : (table?.number.length ?? 0) > 4 ? "text-5xl" : "text-7xl"}`}
            >
              {table?.number ?? "—"}
            </div>
            <h2 className="font-display text-xl text-[#667855]">
              {table?.name || "A place at the celebration"}
            </h2>
            {table?.location && (
              <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-[#6b7561]">
                <MapPin size={13} />
                {table.location}
              </p>
            )}
          </div>
          <div className="p-6">
            <div className="mb-5 flex justify-around text-center">
              <div>
                <p className="text-2xl font-medium text-[#61784e]">
                  {state.arrived}
                </p>
                <p className="mt-1 text-[10px] text-[#6b7361]">ARRIVED</p>
              </div>
              <div className="border-l border-[#e4eadb]" />
              <div>
                <p className="text-2xl font-medium text-[#6b7362]">
                  {remaining}
                </p>
                <p className="mt-1 text-[10px] text-[#6b7361]">EXPECTED</p>
              </div>
            </div>
            {guest.active && data.settings.allowAdminOverCapacity && (
              <div className="mb-4 border-t border-[#e4eadb] pt-3">
                <Toggle
                  label="Admin party-size override"
                  description="Explicitly admit extra attendees. This exception is recorded."
                  checked={override}
                  onChange={(event) => {
                    setOverride(event.target.checked);
                    setCount(1);
                  }}
                />
              </div>
            )}
            {guest.active && (remaining > 0 || override) ? (
              <>
                {override ? (
                  <Field label="Attendees arriving now, including extras">
                    <input
                      aria-label="Override attendee count"
                      type="number"
                      min={1}
                      max={1000}
                      step={1}
                      value={count}
                      onChange={(event) => setCount(Number(event.target.value))}
                      className={inputClass}
                    />
                  </Field>
                ) : (
                  data.settings.allowPartialPartyCheckIn &&
                  remaining > 1 && (
                    <Field label="Arriving now">
                      <Select
                        value={Math.min(count, remaining)}
                        onChange={(event) =>
                          setCount(Number(event.target.value))
                        }
                      >
                        {Array.from({ length: remaining }, (_, index) => (
                          <option key={index} value={index + 1}>
                            {index + 1} {index === 0 ? "guest" : "guests"}
                            {index + 1 === remaining
                              ? " · entire remaining party"
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )
                )}
                <button
                  onClick={checkIn}
                  disabled={
                    saving ||
                    !Number.isInteger(count) ||
                    count < 1 ||
                    count > 1000
                  }
                  className={`${primaryClass} mt-4 w-full`}
                >
                  <CheckCheck size={17} />
                  {saving
                    ? "Welcoming…"
                    : override
                      ? "Check in with override"
                      : "Check in guest"}
                </button>
              </>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-xl bg-[#eff5e8] py-3 text-sm text-[#667a53]">
                <CheckCheck size={17} />
                {guest.active ? "Everyone is here" : "Invitation is inactive"}
              </div>
            )}
          </div>
        </Card>
      </div>
      {editing && (
        <GuestEditor
          data={data}
          reload={reload}
          notice={notice}
          guest={guest}
          close={() => setEditing(false)}
        />
      )}
      {reversal && (
        <ReverseDialog
          data={data}
          reload={reload}
          notice={notice}
          event={reversal}
          close={() => setReversal(null)}
        />
      )}
    </>
  );
}

export function Tables({ data, reload, notice }: AdminProps) {
  const [editor, setEditor] = useState<Table | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = editor && editor !== "new" ? editor : undefined;
  const states = new Map(
    data.guests.map((guest) => [
      guest.id,
      getGuestState(data.checkins, guest.id),
    ]),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await request(
        `/api/admin/tables${current ? `/${current.id}` : ""}`,
        current ? "PATCH" : "POST",
        {
          number: formText(form, "number"),
          name: formText(form, "name"),
          capacity: Number(form.get("capacity")),
          location: formText(form, "location"),
          notes: formText(form, "notes"),
          active: form.has("active"),
        },
      );
      await reload();
      notice(
        current
          ? "Table details updated."
          : "Your new table is ready to welcome guests.",
      );
      setEditor(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeader
        eyebrow="A seat for every story"
        title="Table arrangements"
        description="Keep every place setting accounted for, from the first hello to the final toast."
      >
        <button
          className={primaryClass}
          onClick={() => {
            setError("");
            setEditor("new");
          }}
        >
          <Plus size={16} /> Add table
        </button>
      </PageHeader>
      <div className="relative mb-6 max-w-md">
        <Search
          className="absolute left-3.5 top-3.5 text-[#6e7763]"
          size={16}
        />
        <input
          aria-label="Search tables"
          className={`${inputClass} pl-10`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a table, name or location…"
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {data.tables
          .filter((table) =>
            `${table.number} ${table.name} ${table.location}`
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .map((table) => {
            const allocated = data.guests.filter(
              (guest) => guest.tableId === table.id && guest.active,
            );
            const expected = allocated.reduce(
              (sum, guest) => sum + guest.partySize,
              0,
            );
            const arrived = allocated.reduce(
              (sum, guest) => sum + (states.get(guest.id)?.arrived ?? 0),
              0,
            );
            const over = expected > table.capacity;
            return (
              <Card
                key={table.id}
                className={`overflow-hidden ${!table.active ? "opacity-65" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 p-5">
                  <div className="min-w-0">
                    <p className="mb-1 text-[10px] uppercase tracking-[.18em] text-[#6b7462]">
                      Table
                    </p>
                    <p className="max-w-full break-words font-display text-4xl text-[#60774e]">
                      {table.number}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {!table.active ? (
                      <Badge>Inactive</Badge>
                    ) : over ? (
                      <Badge tone="red">
                        <AlertTriangle size={11} />
                        Over capacity
                      </Badge>
                    ) : (
                      <Badge tone="green">
                        {table.capacity - expected} seats available
                      </Badge>
                    )}
                    <button
                      aria-label={`Edit table ${table.number}`}
                      onClick={() => {
                        setError("");
                        setEditor(table);
                      }}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#6e7664] hover:bg-[#f1f5e9]"
                    >
                      <Edit3 size={15} />
                    </button>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <h2 className="text-sm font-medium text-[#526345]">
                    {table.name || "Wedding reception"}
                  </h2>
                  <p className="mt-1.5 flex min-h-4 items-center gap-1 text-[11px] text-[#6e7564]">
                    {table.location && (
                      <>
                        <MapPin size={11} />
                        {table.location}
                      </>
                    )}
                  </p>
                  <div className="mb-2 mt-5 flex justify-between text-[11px]">
                    <span className="text-[#6a755c]">{expected} allocated</span>
                    <span
                      className={over ? "text-[#946554]" : "text-[#6f7666]"}
                    >
                      {table.capacity} capacity
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#eef2e7]">
                    <div
                      className={`h-full rounded-full ${over ? "bg-[#c38c75]" : "bg-[#a3b88c]"}`}
                      style={{
                        width: `${Math.min(100, (expected / table.capacity) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="mt-5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] text-[#68755c]">
                      <Check size={12} />
                      {arrived} arrived · {Math.max(0, expected - arrived)}{" "}
                      expected
                    </span>
                    <Link
                      href={`/admin/guests?table=${table.id}`}
                      className="inline-flex min-h-9 items-center gap-1 text-[11px] font-medium text-[#637852]"
                    >
                      Guests <ArrowRight size={13} />
                    </Link>
                  </div>
                  {table.notes && (
                    <p className="mt-3 border-t border-[#ecf0e4] pt-3 text-[11px] leading-relaxed text-[#6f7666]">
                      {table.notes}
                    </p>
                  )}
                </div>
              </Card>
            );
          })}
      </div>
      {!data.tables.length && (
        <Card>
          <EmptyState
            icon={Armchair}
            title="Set the scene"
            description="Create your first table, then start assigning guests to their places."
          />
        </Card>
      )}
      {editor && (
        <Modal
          title={
            current
              ? `Edit table ${current.number}`
              : "Make room for the celebration"
          }
          close={() => setEditor(null)}
        >
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <p role="alert" className="text-sm text-[#a75c48]">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-4">
              <Field label="Table number / label">
                <input
                  autoFocus
                  required
                  name="number"
                  defaultValue={current?.number}
                  placeholder="e.g. 12 or VIP-1"
                  maxLength={40}
                  className={inputClass}
                />
              </Field>
              <Field label="Seats / capacity">
                <input
                  required
                  name="capacity"
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={current?.capacity ?? 10}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field label="Table name (optional)">
              <input
                name="name"
                maxLength={100}
                defaultValue={current?.name}
                className={inputClass}
                placeholder="e.g. Gardenia"
              />
            </Field>
            <Field label="Location / zone">
              <input
                name="location"
                maxLength={160}
                defaultValue={current?.location}
                className={inputClass}
                placeholder="e.g. Garden terrace, left side"
              />
            </Field>
            <Field label="Table notes">
              <textarea
                name="notes"
                rows={3}
                maxLength={2000}
                defaultValue={current?.notes}
                className={`${inputClass} h-auto py-3`}
              />
            </Field>
            <Toggle
              name="active"
              label="Active table"
              description="Available for new guest assignments."
              defaultChecked={current?.active ?? true}
            />
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                className={secondaryClass}
                onClick={() => setEditor(null)}
              >
                Cancel
              </button>
              <SaveButton saving={saving}>
                {current ? "Save table" : "Add table"}
              </SaveButton>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function UsersManager({ data, reload, notice }: AdminProps) {
  const [editor, setEditor] = useState<SafeUser | "new" | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = editor && editor !== "new" ? editor : undefined;
  const finalAdmin =
    current?.role === "admin" &&
    current.active &&
    data.users.filter((user) => user.active && user.role === "admin").length ===
      1;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const password = formText(form, "password");
    const body = {
      name: formText(form, "name"),
      username: formText(form, "username"),
      email: formText(form, "email").toLowerCase(),
      role: finalAdmin ? "admin" : formText(form, "role"),
      entrance: formText(form, "entrance"),
      active: finalAdmin || form.has("active"),
      ...(password ? { password } : {}),
    };
    try {
      await request(
        `/api/admin/users${current ? `/${current.id}` : ""}`,
        current ? "PATCH" : "POST",
        body,
      );
      await reload();
      notice(
        current
          ? "Team member updated. Password changes sign out their other sessions."
          : "Team member added. Share their login details securely.",
      );
      setEditor(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeader
        eyebrow="The people behind the welcome"
        title="Welcome team"
        description="Give your ushers everything they need to make arrivals feel effortless."
      >
        <button
          onClick={() => {
            setError("");
            setEditor("new");
          }}
          className={primaryClass}
        >
          <Plus size={16} /> Add team member
        </button>
      </PageHeader>
      <div className="mb-6 flex flex-wrap gap-3">
        <Badge tone="green">
          <Users size={12} />
          {data.users.filter((user) => user.active).length} active team members
        </Badge>
        <Badge>
          <ShieldCheck size={12} />
          {
            data.users.filter((user) => user.role === "admin" && user.active)
              .length
          }{" "}
          administrators
        </Badge>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {data.users.map((user) => {
          const events = data.checkins.filter(
            (event) => event.usherId === user.id && event.event === "CHECK_IN",
          );
          const reversed = new Set(
            data.checkins
              .filter((event) => event.event === "CHECK_IN_REVERSED")
              .map((event) => event.reversesEventId),
          );
          const count = events
            .filter((event) => !reversed.has(event.id))
            .reduce((sum, event) => sum + event.partyCheckedIn, 0);
          return (
            <Card className="p-5" key={user.id}>
              <div className="mb-4 flex items-center justify-between">
                <Avatar name={user.name} size="large" />
                <button
                  onClick={() => {
                    setError("");
                    setEditor(user);
                  }}
                  aria-label={`Edit ${user.name}`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-[#6b745d] hover:bg-[#f2f5eb]"
                >
                  <Edit3 size={16} />
                </button>
              </div>
              <h2 className="text-sm font-semibold text-[#4f623f]">
                {user.name}
              </h2>
              <p className="mt-1 text-xs text-[#6d7462]">@{user.username}</p>
              <div className="mt-3 flex gap-2">
                <Badge tone={user.role === "admin" ? "gold" : "neutral"}>
                  {user.role === "admin" ? (
                    <ShieldCheck size={10} />
                  ) : (
                    <UserRound size={10} />
                  )}
                  {user.role === "admin" ? "Administrator" : "Usher"}
                </Badge>
                <Badge tone={user.active ? "green" : "neutral"}>
                  {user.active ? "Active" : "Inactive"}
                </Badge>
              </div>
              <div className="mt-4 flex items-start gap-2 text-[#6d7462]">
                <Mail size={14} aria-hidden className="mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-medium">Recovery email</p>
                  <p className="mt-1 break-all text-xs">
                    {user.email || "Not added"}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf1e5] pt-4 text-[11px] text-[#6b7361]">
                <span className="flex items-center gap-1.5">
                  <DoorOpen size={12} />
                  {user.entrance || "Reception"}
                </span>
                <Link
                  href={`/admin/checkins?usher=${user.id}`}
                  className="inline-flex min-h-9 items-center gap-1 text-[#657a53]"
                >
                  {count} welcomed <ArrowRight size={12} />
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
      {editor && (
        <Modal
          title={current ? "Edit team member" : "Add to the welcome team"}
          description="Every account is personal, so arrivals and corrections stay easy to trace."
          close={() => setEditor(null)}
        >
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <p role="alert" className="text-sm text-[#a15e4b]">
                {error}
              </p>
            )}
            <Field label="Display name">
              <input
                autoFocus
                required
                name="name"
                maxLength={120}
                defaultValue={current?.name}
                className={inputClass}
                placeholder="e.g. Clara Wilson"
              />
            </Field>
            <Field
              label="Username"
              hint="Letters, numbers, dots, underscores or hyphens."
            >
              <input
                required
                name="username"
                minLength={3}
                maxLength={80}
                pattern="[a-zA-Z0-9._\-]+"
                defaultValue={current?.username}
                autoCapitalize="none"
                autoComplete="off"
                className={inputClass}
              />
            </Field>
            <Field
              label="Recovery email (optional)"
              hint="Used to send password recovery codes. Add an address this team member can access."
            >
              <input
                name="email"
                type="email"
                maxLength={254}
                defaultValue={current?.email ?? ""}
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                className={inputClass}
                placeholder="e.g. clara@example.com"
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Role">
                <Select
                  name="role"
                  defaultValue={current?.role ?? "usher"}
                  disabled={finalAdmin}
                >
                  <option value="usher">Usher</option>
                  <option value="admin">Administrator</option>
                </Select>
              </Field>
              <Field label="Assigned entrance">
                <input
                  name="entrance"
                  maxLength={120}
                  defaultValue={current?.entrance ?? "Main entrance"}
                  className={inputClass}
                />
              </Field>
            </div>
            <Field
              label={
                current ? "Reset password (optional)" : "Temporary password"
              }
              hint={
                current
                  ? "Leave empty to keep the current password. At least 12 characters."
                  : "At least 12 characters. Share it securely with this team member."
              }
            >
              <input
                required={!current}
                name="password"
                type="password"
                minLength={12}
                maxLength={72}
                autoComplete="new-password"
                className={inputClass}
                placeholder={
                  current ? "Leave unchanged" : "Create a strong password"
                }
              />
            </Field>
            <Toggle
              name="active"
              label="Account active"
              description="Allow this team member to sign in."
              disabled={finalAdmin}
              defaultChecked={current?.active ?? true}
            />
            {finalAdmin && (
              <p className="rounded-xl bg-[#f8f3e7] p-3 text-xs leading-relaxed text-[#7e6f4d]">
                This is your last active administrator. Add another
                administrator before changing this role or deactivating the
                account.
              </p>
            )}
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                className={secondaryClass}
                onClick={() => setEditor(null)}
              >
                Cancel
              </button>
              <SaveButton saving={saving}>
                {current ? "Save team member" : "Add team member"}
              </SaveButton>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Checkins({
  data,
  reload,
  notice,
  initialUsher = "",
}: AdminProps & { initialUsher?: string }) {
  const [query, setQuery] = useState("");
  const [usher, setUsher] = useState(initialUsher);
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const [reversal, setReversal] = useState<CheckIn | null>(null);
  const events = data.checkins
    .slice()
    .reverse()
    .filter(
      (event) =>
        (!usher || event.usherId === usher) &&
        (!kind || event.event === kind) &&
        (data.guests
          .find((guest) => guest.id === event.guestId)
          ?.name.toLowerCase()
          .includes(query.toLowerCase()) ??
          false),
    );
  const reversed = new Set(
    data.checkins
      .filter((event) => event.event === "CHECK_IN_REVERSED")
      .map((event) => event.reversesEventId),
  );
  return (
    <>
      <PageHeader
        eyebrow="Every welcome, remembered"
        title="Check-in activity"
        description="A clear record of arrivals and any corrections along the way."
      >
        <a
          download
          href="/api/admin/export/checkins?format=xlsx"
          className={secondaryClass}
        >
          <ArrowDownToLine size={15} /> Export report
        </a>
      </PageHeader>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-3 p-5">
          <div className="relative min-w-48 flex-1">
            <Search
              size={16}
              className="absolute left-3.5 top-3.5 text-[#6f7666]"
            />
            <input
              aria-label="Search check-ins"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              className={`${inputClass} pl-10`}
              placeholder="Find a guest’s arrival…"
            />
          </div>
          <Select
            aria-label="Filter by usher"
            value={usher}
            onChange={(event) => {
              setUsher(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All team members</option>
            {data.users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter event type"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All activity</option>
            <option value="CHECK_IN">Arrivals</option>
            <option value="CHECK_IN_REVERSED">Reversals</option>
          </Select>
        </div>
        {events.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-[#edf0e7] bg-[#fafbf7] text-[10px] text-[#6d7664]">
                <tr>
                  {["GUEST", "EVENT", "ARRIVAL", "WELCOMED BY", ""].map(
                    (heading, index) => (
                      <th key={index} className="px-5 py-3 font-medium">
                        {heading}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {events.slice((page - 1) * 15, page * 15).map((event) => {
                  const guest = data.guests.find(
                    (item) => item.id === event.guestId,
                  );
                  return (
                    <tr
                      key={event.id}
                      className="border-b border-[#eef1e8] last:border-0"
                    >
                      <td className="px-5 py-4">
                        <Link
                          className="font-medium text-[#556948]"
                          href={`/admin/guests/${event.guestId}`}
                        >
                          {guest?.name}
                        </Link>
                        <p className="mt-1 text-[10px] text-[#6d7462]">
                          {event.partyCheckedIn}{" "}
                          {event.partyCheckedIn === 1 ? "guest" : "guests"} ·
                          Table{" "}
                          {event.tableNumber ??
                            (guest ? tableFor(data, guest)?.number : "—")}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <Badge
                          tone={
                            event.event === "CHECK_IN_REVERSED" ||
                            reversed.has(event.id)
                              ? "gold"
                              : "green"
                          }
                        >
                          {event.event === "CHECK_IN_REVERSED"
                            ? "Reversal"
                            : reversed.has(event.id)
                              ? "Reversed arrival"
                              : "Checked in"}
                        </Badge>
                        {event.reason && (
                          <p className="mt-2 max-w-44 text-[10px] leading-relaxed text-[#6b7262]">
                            {event.reason}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 text-[#6d7662]">
                        {date(event.timestamp, data.settings.timezone)}
                      </td>
                      <td className="px-5 py-4 text-[#68755c]">
                        {
                          data.users.find((user) => user.id === event.usherId)
                            ?.name
                        }
                        <p className="mt-1 text-[10px] text-[#6f7665]">
                          {event.entrance}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        {event.event === "CHECK_IN" &&
                          !reversed.has(event.id) && (
                            <button
                              className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[#7f7050]"
                              onClick={() => setReversal(event)}
                            >
                              <RotateCcw size={13} />
                              Reverse
                            </button>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Clock3}
            title="No arrivals to show"
            description="Check-ins appear here as your welcome team greets guests. Try clearing any filters."
          />
        )}
        <Pagination page={page} setPage={setPage} total={events.length} />
      </Card>
      {reversal && (
        <ReverseDialog
          data={data}
          reload={reload}
          notice={notice}
          event={reversal}
          close={() => setReversal(null)}
        />
      )}
    </>
  );
}
