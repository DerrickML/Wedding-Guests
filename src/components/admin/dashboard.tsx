"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  Clock3,
  DoorOpen,
  Heart,
  Plus,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Armchair,
  type LucideIcon,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  getGuestState,
  number,
  primaryClass,
  secondaryClass,
  time,
  type AdminProps,
} from "./shared";

type Stats = {
  totalInvitations: number;
  expected: number;
  arrived: number;
  remaining: number;
  percentage: number;
  vipExpected: number;
  vipArrived: number;
  byEntrance: { name: string; count: number }[];
  byUsher: { name: string; count: number }[];
  overTime: { time: string; count: number }[];
};

function Metric({
  icon: Icon,
  label,
  value,
  children,
  highlight,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  children: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <Card
      className={`relative overflow-hidden p-5 ${highlight ? "!border-[#cfdcc6] !bg-[#f0f5eb]" : ""}`}
    >
      <div className="mb-5 flex items-center justify-between">
        <span className="text-xs font-medium text-[#6b7662]">{label}</span>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${highlight ? "bg-[#e0ead7] text-[#59764b]" : "bg-[#f3f5ef] text-[#6c7860]"}`}
        >
          <Icon size={17} strokeWidth={1.6} />
        </span>
      </div>
      <div className="text-[37px] font-medium leading-none tracking-[-.04em] text-[#2b4533]">
        {value}
      </div>
      <div className="mt-4 text-[11px] text-[#6d7265]">{children}</div>
    </Card>
  );
}

export function Dashboard({ data }: AdminProps) {
  const [chartView, setChartView] = useState("all");
  const active = data.guests.filter((guest) => guest.active);
  const states = new Map(
    active.map((guest) => [guest.id, getGuestState(data.checkins, guest.id)]),
  );
  const expected = active.reduce((sum, guest) => sum + guest.partySize, 0);
  const arrived = active.reduce(
    (sum, guest) => sum + (states.get(guest.id)?.arrived ?? 0),
    0,
  );
  const stats = data.stats as unknown as Stats | undefined;
  const rate = expected ? Math.round((arrived / expected) * 100) : 0;
  const vipExpected = active
    .filter((guest) => guest.vip)
    .reduce((sum, guest) => sum + guest.partySize, 0);
  const vipArrived = active
    .filter((guest) => guest.vip)
    .reduce((sum, guest) => sum + (states.get(guest.id)?.arrived ?? 0), 0);
  const activeTables = data.tables.filter((table) => table.active);
  const totalCapacity = activeTables.reduce(
    (sum, table) => sum + table.capacity,
    0,
  );
  const recent = data.checkins
    .filter((event) => event.event === "CHECK_IN")
    .slice()
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 5);
  const overCapacity = activeTables.filter(
    (table) =>
      active
        .filter((guest) => guest.tableId === table.id)
        .reduce((sum, guest) => sum + guest.partySize, 0) > table.capacity,
  ).length;
  const unassigned = active.filter(
    (guest) =>
      !data.tables.some((table) => table.id === guest.tableId && table.active),
  ).length;
  const rawSeries = stats?.overTime ?? [];
  const series = chartView === "recent" ? rawSeries.slice(-6) : rawSeries;
  const graphMax = Math.max(4, ...series.map((point) => point.count));
  const graphPoints = series.map((point, index) => ({
    x: 12 + index * (656 / Math.max(series.length - 1, 1)),
    y: 166 - (point.count / graphMax) * 136,
  }));
  const line = graphPoints
    .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`)
    .join(" ");
  const area = graphPoints.length
    ? `${line} L ${graphPoints.at(-1)?.x} 174 L ${graphPoints[0].x} 174 Z`
    : "";
  const eventDate = data.settings.eventDate
    ? new Date(
        `${data.settings.eventDate.slice(0, 10)}T12:00:00`,
      ).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Wedding day";

  return (
    <>
      <PageHeader
        eyebrow="A little planning. A lot of love."
        title="Reception overview"
        description="Every guest welcomed. Every detail in place."
      >
        <Link href="/admin/export" className={secondaryClass}>
          <ArrowDownToLine size={15} /> Export report
        </Link>
        <Link href="/admin/guests?add=1" className={primaryClass}>
          <Plus size={16} /> Add guest
        </Link>
      </PageHeader>

      <section className="relative mb-6 flex flex-wrap items-center justify-between gap-5 overflow-hidden rounded-2xl border border-[#e0e7d7] bg-[#edf2e7] px-6 py-5 sm:px-7">
        <div className="relative z-10 flex items-center gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[#d7e1ca] bg-[#f6f8f0] text-[#697559]">
            <Heart size={22} strokeWidth={1.3} />
          </span>
          <div>
            <h2 className="font-display text-[22px] tracking-tight text-[#374d32]">
              {data.settings.coupleNames || data.settings.eventName}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6a755e]">
              <span className="flex items-center gap-1.5">
                <CalendarDays size={12} />
                {eventDate}
              </span>
              <span className="h-1 w-1 rounded-full bg-[#b3bda6]" />
              <span>{data.settings.eventName}</span>
            </div>
          </div>
        </div>
        <div className="relative z-10 flex items-center gap-2 rounded-full border border-[#d7e2cc] bg-[#f8faf3] px-3 py-2 text-[11px] font-medium text-[#637a4f]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#83a46a]" /> Your
          reception, in real time
        </div>
        <svg
          aria-hidden
          className="pointer-events-none absolute right-48 top-[-35px] h-48 w-48 text-[#6c7265]/50"
          viewBox="0 0 140 160"
          fill="none"
        >
          <path
            d="M36 168C44 120 74 104 92 19M55 117C9 99 12 67 12 67C48 65 67 91 55 117ZM79 75C101 77 126 58 127 35C100 33 75 51 79 75ZM85 52C58 47 46 23 51 2C76 11 92 30 85 52Z"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </section>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        <Metric icon={Users} label="Expected guests" value={number(expected)}>
          <span className="font-medium text-[#66775b]">
            {number(active.length)} invitations
          </span>{" "}
          on the guest list
        </Metric>
        <Metric
          icon={CheckCheck}
          label="Checked in"
          value={number(arrived)}
          highlight
        >
          <span className="inline-flex items-center gap-1 font-medium text-[#5e7849]">
            <TrendingUp size={12} />
            {rate}% of expected guests
          </span>
        </Metric>
        <Metric
          icon={Clock3}
          label="Yet to arrive"
          value={number(Math.max(0, expected - arrived))}
        >
          A warm welcome is waiting
        </Metric>
        <Metric
          icon={Armchair}
          label="Tables ready"
          value={number(activeTables.length)}
        >
          <span className="font-medium text-[#66775b]">
            {number(totalCapacity)} seats
          </span>{" "}
          across your reception
        </Metric>
      </div>

      <div className="mb-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-6">
            <div>
              <h2 className="text-sm font-semibold text-[#3d4e35]">
                Arrival activity
              </h2>
              <p className="mt-1 text-[11px] text-[#6d7266]">
                A little closer to a full celebration
              </p>
            </div>
            <select
              aria-label="Arrival chart time range"
              value={chartView}
              onChange={(event) => setChartView(event.target.value)}
              className="min-h-10 rounded-lg border border-[#e6eade] bg-white px-3 text-[11px] text-[#6a775d]"
            >
              <option value="all">All arrivals</option>
              <option value="recent">Latest 6 periods</option>
            </select>
          </div>
          {series.length ? (
            <div className="px-6 pb-5 pt-5">
              <div className="flex items-center gap-2 text-[10px] text-[#6f7568]">
                <span className="h-2 w-2 rounded-full bg-[#7d9a62]" /> Guests
                arriving
              </div>
              <svg
                role="img"
                aria-label={`Arrival activity across ${series.length} time periods. ${arrived} guests currently checked in.`}
                viewBox="0 0 690 210"
                className="mt-2 w-full overflow-visible"
              >
                <defs>
                  <linearGradient id="arrivalFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#cadcb8" stopOpacity=".65" />
                    <stop offset="100%" stopColor="#eaf1e3" stopOpacity=".15" />
                  </linearGradient>
                </defs>
                {[0, 1, 2, 3].map((tick) => (
                  <g key={tick}>
                    <line
                      x1="12"
                      y1={30 + tick * 48}
                      x2="670"
                      y2={30 + tick * 48}
                      stroke="#edf0e8"
                      strokeDasharray="3 4"
                    />
                    <text
                      x="676"
                      y={34 + tick * 48}
                      fontSize="9"
                      fill="#a0a795"
                    >
                      {Math.round(graphMax * (1 - tick / 3))}
                    </text>
                  </g>
                ))}
                <path d={area} fill="url(#arrivalFill)" />
                <path
                  d={line}
                  fill="none"
                  stroke="#89a76c"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {graphPoints.map((point, index) => (
                  <g key={index}>
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r="3.5"
                      fill="#7a985e"
                      stroke="white"
                      strokeWidth="2"
                    >
                      <title>
                        {series[index].time}: {series[index].count} arrivals
                      </title>
                    </circle>
                    {(index === 0 ||
                      index === graphPoints.length - 1 ||
                      index % Math.max(1, Math.ceil(graphPoints.length / 6)) ===
                        0) && (
                      <text
                        x={point.x}
                        y="202"
                        fontSize="9"
                        fill="#9ba38f"
                        textAnchor={
                          index === 0
                            ? "start"
                            : index === graphPoints.length - 1
                              ? "end"
                              : "middle"
                        }
                      >
                        {series[index].time.includes("T")
                          ? time(series[index].time, data.settings.timezone)
                          : series[index].time}
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            </div>
          ) : (
            <EmptyState
              icon={TrendingUp}
              title="The celebration is about to begin"
              description="Your arrival activity will appear as ushers welcome the first guests."
            />
          )}
        </Card>
        <Card className="flex flex-col p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#3d4e35]">
              A room filling with love
            </h2>
            <Heart size={15} className="text-[#6c765e]" />
          </div>
          <div className="relative mx-auto my-5 h-36 w-36">
            <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
              <circle
                cx="80"
                cy="80"
                r="66"
                fill="none"
                stroke="#edf1e7"
                strokeWidth="10"
              />
              <circle
                cx="80"
                cy="80"
                r="66"
                fill="none"
                stroke="#91a877"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${Math.min(rate, 100) * 4.147} 414.7`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-display text-4xl text-[#3b5034]">
                {rate}
                <span className="text-2xl">%</span>
              </span>
              <span className="mt-1 text-[10px] text-[#6c7363]">
                of guests welcomed
              </span>
            </div>
          </div>
          <div className="mt-auto flex items-center justify-between border-t border-[#e9eee1] pt-4 text-xs">
            <span className="flex items-center gap-1.5 text-[#837141]">
              <Sparkles size={13} /> VIP arrivals
            </span>
            <span className="font-medium text-[#556449]">
              {vipArrived}{" "}
              <span className="font-normal text-[#6e7566]">
                of {vipExpected}
              </span>
            </span>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-6 py-5">
            <div>
              <h2 className="text-sm font-semibold text-[#3d4e35]">
                Recently welcomed
              </h2>
              <p className="mt-1 text-[11px] text-[#6d7266]">
                The latest guests to join the celebration
              </p>
            </div>
            <Link
              href="/admin/checkins"
              className="inline-flex min-h-10 items-center gap-1 text-[11px] font-medium text-[#667753]"
            >
              View all <ArrowRight size={13} />
            </Link>
          </div>
          {recent.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-y border-[#edf0e7] bg-[#fafbf7] text-[10px] font-medium text-[#6d7365]">
                    <th className="px-6 py-3 font-medium">GUEST</th>
                    <th className="px-3 py-3 font-medium">TABLE</th>
                    <th className="px-3 py-3 font-medium">ARRIVAL</th>
                    <th className="px-6 py-3 text-right font-medium">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((event) => {
                    const guest = data.guests.find(
                      (item) => item.id === event.guestId,
                    );
                    const table = data.tables.find(
                      (item) => item.id === guest?.tableId,
                    );
                    const state = guest
                      ? getGuestState(data.checkins, guest.id)
                      : null;
                    return (
                      <tr
                        key={event.id}
                        className="border-b border-[#f0f2eb] last:border-0"
                      >
                        <td className="px-6 py-3.5">
                          <Link
                            href={`/admin/guests/${event.guestId}`}
                            className="flex items-center gap-3"
                          >
                            <Avatar name={guest?.name ?? "Guest"} />
                            <span>
                              <span className="block whitespace-nowrap text-xs font-medium text-[#43503c]">
                                {guest?.name ?? "Guest"}
                                {guest?.vip && (
                                  <Sparkles
                                    className="ml-1.5 inline text-[#806f45]"
                                    size={11}
                                  />
                                )}
                              </span>
                              <span className="mt-1 block text-[10px] text-[#6e7367]">
                                {guest?.category || "Wedding guest"} · Party of{" "}
                                {guest?.partySize ?? 1}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-3 py-3.5">
                          <span className="inline-flex h-8 min-w-9 items-center justify-center rounded-lg border border-[#e8ecdf] bg-[#f8faf4] px-2 font-display text-sm text-[#6a7958]">
                            {table?.number ?? "—"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-[11px] text-[#6d7465]">
                          {time(event.timestamp, data.settings.timezone)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <Badge tone={state?.arrived ? "green" : "neutral"}>
                            {state?.arrived ? (
                              <Check size={10} />
                            ) : (
                              <Clock3 size={10} />
                            )}
                            {state?.arrived ? "Checked in" : "Reversed"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title="Ready for the first hello"
              description="Recent arrivals will appear here automatically."
            />
          )}
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#3d4e35]">
                At the entrances
              </h2>
              <DoorOpen size={15} className="text-[#6b7660]" />
            </div>
            {stats?.byEntrance?.length ? (
              stats.byEntrance.map((entrance) => (
                <div className="mb-4 last:mb-0" key={entrance.name}>
                  <div className="mb-2 flex justify-between gap-3 text-[11px]">
                    <span className="text-[#6b755f]">
                      {entrance.name || "Reception"}
                    </span>
                    <span className="font-medium text-[#5b7050]">
                      {entrance.count}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#edf1e7]">
                    <div
                      className="h-full rounded-full bg-[#a6b992]"
                      style={{
                        width: `${arrived ? Math.min(100, (entrance.count / arrived) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs leading-relaxed text-[#6d7364]">
                Entrance activity will appear with your first check-in.
              </p>
            )}
          </Card>
          <Link
            href="/admin/system"
            className="block rounded-2xl border border-[#e1e7d7] bg-[#f1f5eb] p-5 transition hover:bg-[#eaf0e2]"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e4edd9] text-[#667951]">
                <ShieldCheck size={20} strokeWidth={1.5} />
              </span>
              <ArrowUpRight size={17} className="text-[#6a735e]" />
            </div>
            <h2 className="text-sm font-semibold text-[#4c633d]">
              Peace of mind, built in
            </h2>
            <p className="mt-2 text-[11px] leading-relaxed text-[#6b7660]">
              {overCapacity || unassigned
                ? `${overCapacity} capacity warnings · ${unassigned} unassigned guests. Review before arrivals.`
                : "Review your guest list, table capacity and backups before the big moment."}
            </p>
            <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-medium text-[#637950]">
              View event readiness <ChevronRight size={13} />
            </span>
          </Link>
        </div>
      </div>
      {!!stats?.byUsher?.length && (
        <Card className="mt-5 px-6 py-5">
          <h2 className="mb-4 text-sm font-semibold text-[#3d4e35]">
            Your welcome team
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stats.byUsher.map((usher) => (
              <div key={usher.name} className="flex items-center gap-3">
                <Avatar name={usher.name} />
                <div>
                  <p className="text-xs font-medium text-[#536449]">
                    {usher.name}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6e7665]">
                    {number(usher.count)} guests welcomed
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 px-1 text-[10px] text-[#6e7366]">
        <span className="flex items-center gap-1.5">
          <Heart size={10} /> A warm welcome makes a beautiful beginning.
        </span>
        <span>Updates automatically every 20 seconds</span>
      </div>
    </>
  );
}
