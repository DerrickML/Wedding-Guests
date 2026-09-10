"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Search,
  Clock3,
  LayoutGrid,
  RefreshCw,
  ArrowUpRight,
  LogOut,
  ChevronDown,
  Menu,
  X,
  Users,
  SlidersHorizontal,
  Upload,
  Download,
  ShieldCheck,
  Activity,
  CalendarDays,
  WifiOff,
  Heart,
  ClipboardList,
  CircleCheck,
  CircleHelp,
  Mail,
} from "lucide-react";
import { useReception } from "./reception-provider";
import { BrandMark } from "./brand";
import { AccountEmailDialog } from "./account-email-dialog";

const usherNav = [
  { href: "/usher/search", label: "Guest lookup", icon: Search },
  { href: "/usher/recent", label: "Recent check-ins", icon: Clock3 },
  { href: "/usher/tables", label: "Table guide", icon: LayoutGrid },
  { href: "/usher/sync", label: "Sync & offline", icon: RefreshCw },
];
const adminNav = [
  { href: "/admin", label: "Overview", icon: LayoutGrid },
  { href: "/admin/guests", label: "Guest list", icon: Users },
  { href: "/admin/tables", label: "Tables & seating", icon: ClipboardList },
  { href: "/admin/checkins", label: "Check-ins", icon: CircleCheck },
  { href: "/admin/users", label: "Team", icon: Users },
  { href: "/admin/import", label: "Import guests", icon: Upload },
  { href: "/admin/export", label: "Export reports", icon: Download },
  { href: "/admin/backups", label: "Backups", icon: ShieldCheck },
  { href: "/admin/audit", label: "Audit log", icon: Clock3 },
  { href: "/admin/settings", label: "Event settings", icon: SlidersHorizontal },
  { href: "/admin/system", label: "Event readiness", icon: Activity },
];

export function AppShell({
  children,
  area = "usher",
}: {
  children: ReactNode;
  area?: "admin" | "usher";
}) {
  const {
    data,
    loading,
    error,
    online,
    syncing,
    pending,
    storageReady,
    refresh,
    logout,
    notify,
  } = useReception();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const nav = area === "admin" ? adminNav : usherNav;
  const active =
    nav.find((item) => item.href === pathname) ??
    nav.find(
      (item) => item.href !== "/admin" && pathname.startsWith(item.href),
    );
  const pendingCount = pending.filter((op) => op.status === "pending").length;
  useEffect(() => {
    if (!loading && data && area === "admin" && data.user.role !== "admin")
      router.replace("/usher/search");
  }, [data, loading, area, router]);
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  if (loading || (data && area === "admin" && data.user.role !== "admin"))
    return (
      <div className="loading-screen">
        <BrandMark />
        <div className="spinner" />
        <p>Preparing your reception desk…</p>
      </div>
    );
  if (!data)
    return (
      <div className="loading-screen">
        <BrandMark />
        <h1>Let’s get you connected.</h1>
        <p>{error || "Sign in to open your reception desk."}</p>
        <div className="flex gap-3">
          <Link className="button button-primary" href="/login">
            Sign in
          </Link>
          <button
            className="button button-secondary"
            onClick={() => void refresh()}
          >
            Try again
          </button>
        </div>
      </div>
    );

  const date = new Date(
    `${data.settings.eventDate}T12:00:00Z`,
  ).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: data.settings.timezone,
  });
  return (
    <div
      className="app-shell"
      style={
        {
          "--accent": data.settings.accentColor || "#254d3e",
        } as React.CSSProperties
      }
    >
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      {menuOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside
        className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}
        aria-label="Main navigation"
      >
        <Link
          href={area === "admin" ? "/admin" : "/usher/search"}
          className="brand"
        >
          <span className="brand-symbol">
            <BrandMark />
          </span>
          <span>
            <strong>
              ever after<span className="brand-dot">.</span>
            </strong>
            <small>THE RECEPTION COMPANION</small>
          </span>
        </Link>
        <div className="event-switcher">
          <span className="event-monogram">
            {data.settings.monogram || "A&O"}
          </span>
          <span>
            <strong>
              {data.settings.coupleNames || data.settings.eventName}
            </strong>
            <small>The wedding reception</small>
          </span>
          <ChevronDown size={15} />
        </div>
        <p className="nav-label">
          {area === "admin" ? "EVENT MANAGEMENT" : "RECEPTION DESK"}
        </p>
        <nav className="main-nav">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={(event) => {
                if (!online && item.href.startsWith("/usher/")) {
                  event.preventDefault();
                  window.history.pushState(null, "", item.href);
                }
              }}
              className={`nav-item ${active?.href === item.href ? "nav-item-active" : ""}`}
              aria-current={active?.href === item.href ? "page" : undefined}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.href === "/usher/sync" &&
              pending.some((op) => op.status !== "resolved") ? (
                <span className="nav-count">
                  {pending.filter((op) => op.status !== "resolved").length}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {area === "usher" && (
            <div className="sidebar-tip">
              <span className="tip-icon">
                <Heart size={18} />
              </span>
              <strong>
                A small gesture.
                <br />A beautiful welcome.
              </strong>
              <p>
                You’re the first smile
                <br />
                of their celebration.
              </p>
            </div>
          )}
          {data.user.role === "admin" && (
            <Link
              className="workspace-link"
              href={area === "admin" ? "/usher/search" : "/admin"}
            >
              <SlidersHorizontal size={17} />
              {area === "admin" ? "Open reception desk" : "Admin workspace"}
              <ArrowUpRight size={16} />
            </Link>
          )}
          <div className="user-profile">
            <button
              type="button"
              aria-label="Account email"
              onClick={() => setAccountOpen(true)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 text-left hover:bg-[#f0f4e9]"
            >
              <span className="avatar shrink-0">
                {data.user.name
                  .split(" ")
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <span className="min-w-0">
                <strong className="truncate">{data.user.name}</strong>
                <small>{data.user.entrance || "Event team"}</small>
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#65745a]">
                  <Mail size={11} aria-hidden />
                  Account email
                </span>
              </span>
            </button>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => void logout()}
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
            <span className="breadcrumb-parent">
              {area === "admin" ? "Your wedding" : "Reception"}
            </span>
            <span className="breadcrumb-divider">/</span>
            <strong>{active?.label || "Guest details"}</strong>
          </div>
          <div className="topbar-actions">
            <Link
              className={`connection-chip ${online ? "" : "is-offline"}`}
              href="/usher/sync"
            >
              {online ? <span className="status-dot" /> : <WifiOff size={14} />}
              <span>
                {syncing ? "Syncing" : online ? "Online" : "Offline"}
                {pendingCount ? ` · ${pendingCount} pending` : ""}
              </span>
            </Link>
            <span className="topbar-divider" />
            <button
              aria-label="Refresh guest list"
              className="refresh-button"
              onClick={() =>
                void refresh().then(() => notify("Guest list refreshed."))
              }
              disabled={syncing || !online}
            >
              <RefreshCw size={16} className={syncing ? "spin" : ""} />
              <span>Refresh guest list</span>
            </button>
          </div>
        </header>
        {!online && (
          <div className="connection-banner" role="status">
            <WifiOff size={17} />
            <span>
              You’re offline. Your saved guest list is ready. Check-ins will
              sync when you reconnect.
            </span>
          </div>
        )}
        {!storageReady && (
          <div className="connection-banner" role="alert">
            <CircleHelp size={17} />
            This browser can’t save data locally. Keep an internet connection
            for check-ins.
          </div>
        )}
        {error && (
          <div className="connection-banner" role="alert">
            {error}
          </div>
        )}
        <main
          id="main-content"
          className={`main-content ${area === "admin" ? "admin-main" : ""}`}
        >
          {children}
        </main>
        <footer className="app-footer">
          <span>Made for a day to remember.</span>
          <span>
            <CalendarDays size={13} />
            {date}
            <span className="footer-dot">·</span>
            <Heart size={12} /> ever after
          </span>
        </footer>
      </div>
      {accountOpen && (
        <AccountEmailDialog
          currentEmail={data.user.email}
          close={() => setAccountOpen(false)}
        />
      )}
    </div>
  );
}
