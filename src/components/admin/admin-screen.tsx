"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle, RefreshCw } from "lucide-react";
import { useReception } from "@/components/reception-provider";
import { Dashboard } from "./dashboard";
import {
  Guests,
  GuestDetail,
  Tables,
  UsersManager,
  Checkins,
} from "./management";
import {
  ImportGuests,
  Exports,
  Backups,
  Audit,
  SettingsPanel,
  System,
} from "./operations";
import {
  Card,
  EmptyState,
  NoticeBanner,
  errorMessage,
  request,
  secondaryClass,
  type Overview,
  type Notice,
} from "./shared";

export function AdminScreen({
  section,
  guestId,
  query = {},
}: {
  section: string;
  guestId?: string;
  query?: Record<string, string | undefined>;
}) {
  const [data, setData] = useState<Overview | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [error, setError] = useState("");
  const { refresh, data: directory } = useReception();
  const notify = useCallback((text: string, isError = false) => {
    setNotice({ text, error: isError });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  const load = useCallback(async () => {
    try {
      const result = await request<Overview>("/api/admin/overview");
      setData(result);
      setError("");
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }, []);
  const reload = useCallback(async () => {
    await load();
    await refresh();
  }, [load, refresh]);
  useEffect(() => {
    void load();
    const interval = setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible")
        void load();
    }, 20_000);
    return () => clearInterval(interval);
  }, [load, directory?.version]);
  if (!data)
    return error ? (
      <Card>
        <EmptyState
          icon={AlertTriangle}
          title="Let’s get your reception connected"
          description={error}
        >
          <button onClick={() => void load()} className={secondaryClass}>
            <RefreshCw size={15} />
            Try again
          </button>
        </EmptyState>
      </Card>
    ) : (
      <div
        role="status"
        className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-sm text-[#6a785f]"
      >
        <LoaderCircle size={25} strokeWidth={1.5} className="animate-spin" />
        Gathering the details of your day…
      </div>
    );
  const props = { data, reload, notice: notify };
  return (
    <div className="admin-content">
      <NoticeBanner
        notice={notice || (error ? { text: error, error: true } : null)}
        clear={() => {
          setNotice(null);
          setError("");
        }}
      />
      {section === "dashboard" ? (
        <Dashboard {...props} />
      ) : section === "guests" ? (
        <Guests
          {...props}
          initialAdd={query.add === "1"}
          initialTable={query.table}
        />
      ) : section === "guest" ? (
        <GuestDetail {...props} guestId={guestId ?? ""} />
      ) : section === "tables" ? (
        <Tables {...props} />
      ) : section === "users" ? (
        <UsersManager {...props} />
      ) : section === "checkins" ? (
        <Checkins {...props} initialUsher={query.usher} />
      ) : section === "import" ? (
        <ImportGuests {...props} />
      ) : section === "export" ? (
        <Exports />
      ) : section === "backups" ? (
        <Backups {...props} />
      ) : section === "audit" ? (
        <Audit {...props} />
      ) : section === "settings" ? (
        <SettingsPanel {...props} />
      ) : section === "system" ? (
        <System {...props} />
      ) : null}
    </div>
  );
}
