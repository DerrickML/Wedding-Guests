'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CheckCircle2, AlertCircle, X, Info } from 'lucide-react';
import { api, ApiError } from '@/lib/api-client';
import type { Bootstrap, DirectoryGuest, PendingOperation } from '@/lib/client-types';
import { cacheDirectory, clearDirectory, clearUserData, getDeviceId, getOperations, readDirectory, removeOperation, saveOperation } from '@/lib/offline/cache';

type Notice = { message: string; type: 'success' | 'error' | 'info' };
type ReceptionContext = {
  data: Bootstrap | null; loading: boolean; error: string | null; online: boolean; syncing: boolean;
  pending: PendingOperation[]; storageReady: boolean; notice: Notice | null;
  refresh: () => Promise<void>; notify: (message: string, type?: Notice['type']) => void;
  checkIn: (guest: DirectoryGuest, count: number) => Promise<boolean>;
  logout: () => Promise<void>; clearConflict: (id: string) => Promise<void>;
};
const Context = createContext<ReceptionContext | null>(null);
export function useReception() { const value = useContext(Context); if (!value) throw new Error('ReceptionProvider is required'); return value; }

export function ReceptionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<Bootstrap | null>(null);
  const current = useRef<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [pending, setPending] = useState<PendingOperation[]>([]);
  const [storageReady, setStorageReady] = useState(true);
  const [notice, setNotice] = useState<Notice | null>(null);
  const flushing = useRef(false);
  const fetching = useRef<Promise<void> | null>(null);
  const authGeneration = useRef(0);
  const signingOut = useRef(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string, type: Notice['type'] = 'success') => {
    setNotice({ message, type });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), type === 'error' ? 10000 : 6000);
  }, []);
  const setDirectory = useCallback((next: Bootstrap | null) => { current.current = next; setData(next); }, []);

  const refresh = useCallback(async () => {
    if (fetching.current) return fetching.current;
    const work = async () => {
      const generation = authGeneration.current;
      try {
        const previous = current.current;
        const response = await api<Bootstrap | { unchanged: true; version: string; syncedAt: string; sessionExpiresAt: string }>(previous ? `/api/sync/changes?version=${encodeURIComponent(previous.version)}` : '/api/sync/bootstrap');
        const next = 'unchanged' in response && previous ? { ...previous, syncedAt: response.syncedAt, sessionExpiresAt: response.sessionExpiresAt } : response as Bootstrap;
        if (generation !== authGeneration.current) return;
        if (current.current && next.user.id !== current.current.user.id) setPending([]);
        setDirectory(next); setOnline(true); setError(null);
        try { await cacheDirectory(next); setPending(await getOperations(next.user.id)); setStorageReady(true); }
        catch { setStorageReady(false); }
      } catch (caught) {
        if (generation !== authGeneration.current) return;
        if (caught instanceof ApiError && caught.status === 401) {
          if (generation !== authGeneration.current) return;
          authGeneration.current++;
          setDirectory(null); await clearDirectory().catch(() => {});
          setError('Your session has ended. Sign in to continue.');
          if (pathname !== '/login') router.replace('/login');
        } else if (caught instanceof ApiError) { setError(caught.message); }
        else {
          setOnline(false);
          try {
            const cached = await readDirectory();
            if (generation !== authGeneration.current) return;
            if (cached && Date.parse(cached.sessionExpiresAt) > Date.now()) {
              setDirectory(cached); setPending(await getOperations(cached.user.id)); setError(null);
            } else { setDirectory(null); setError('Connect to the internet and sign in to prepare this device.'); }
          } catch { setStorageReady(false); setError('Local storage is unavailable. Connect to the internet to continue.'); }
        }
      } finally { setLoading(false); }
    };
    fetching.current = work().finally(() => { fetching.current = null; });
    return fetching.current;
  }, [pathname, router, setDirectory]);

  const flush = useCallback(async () => {
    if (flushing.current || !navigator.onLine || !current.current) return;
    flushing.current = true; setSyncing(true);
    const run = async () => {
      const userId = current.current?.user.id;
      if (!userId) return;
      const operations = await getOperations(userId);
      for (const operation of operations.filter(op => op.status === 'pending')) {
        if (current.current?.user.id !== userId) break;
        try {
          const { guestId, partyCheckedIn, clientOperationId, deviceId, expectedArrived } = operation;
          await api('/api/checkins', { method: 'POST', body: JSON.stringify({ guestId, partyCheckedIn, clientOperationId, deviceId, expectedArrived, expectedUserId: userId }) });
          await removeOperation(operation.clientOperationId);
          setOnline(true);
        } catch (caught) {
          if (caught instanceof ApiError && caught.status === 401) {
            authGeneration.current++; setDirectory(null); setPending([]);
            if (fetching.current) await fetching.current;
            await clearDirectory().catch(() => setStorageReady(false));
            notify('Sign in again to sync your saved check-ins.', 'error'); router.replace('/login'); break;
          }
          if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500 && caught.status !== 429) {
            await saveOperation({ ...operation, status: 'conflict', message: caught.message });
            notify(caught.message + ' Review it in Sync & offline.', 'error');
          } else { if (!(caught instanceof ApiError)) setOnline(false); break; }
        }
      }
      if (current.current?.user.id === userId) setPending(await getOperations(userId));
      if (navigator.onLine) await refresh();
    };
    try {
      if (navigator.locks) await navigator.locks.request('ever-after-sync', { ifAvailable: true }, async lock => { if (lock) await run(); });
      else await run();
    } catch { setStorageReady(false); }
    finally { flushing.current = false; setSyncing(false); }
  }, [notify, refresh, router, setDirectory]);

  useEffect(() => {
    setOnline(navigator.onLine);
    if (pathname !== '/login') void refresh().then(flush); else setLoading(false);
    const connect = () => { setOnline(true); void refresh().then(flush); };
    const disconnect = () => setOnline(false);
    const visible = () => { if (document.visibilityState === 'visible' && pathname !== '/login') void refresh().then(flush); };
    window.addEventListener('online', connect); window.addEventListener('offline', disconnect); document.addEventListener('visibilitychange', visible);
    const interval = setInterval(() => { if (pathname !== '/login' && navigator.onLine && document.visibilityState === 'visible') void flush(); }, 20000);
    return () => { window.removeEventListener('online', connect); window.removeEventListener('offline', disconnect); document.removeEventListener('visibilitychange', visible); clearInterval(interval); };
  }, [pathname, refresh, flush]);

  useEffect(() => {
    if (!data) return;
    const expiresIn = Date.parse(data.sessionExpiresAt) - Date.now();
    const timer = setTimeout(() => {
      authGeneration.current++; setDirectory(null); setPending([]);
      setError('Your session has ended. Sign in to continue; pending check-ins are saved.');
      void (async () => { if (fetching.current) await fetching.current; await clearDirectory().catch(() => setStorageReady(false)); })();
      router.replace('/login');
    }, Math.max(0, expiresIn));
    return () => clearTimeout(timer);
  }, [data?.sessionExpiresAt, data, router, setDirectory]);

  const checkIn = useCallback(async (guest: DirectoryGuest, count: number) => {
    const snapshot = current.current;
    if (signingOut.current) { notify('Signing out. Please wait before starting another check-in.', 'info'); return false; }
    if (!snapshot || Date.parse(snapshot.sessionExpiresAt) <= Date.now()) { notify('Your session has ended. Sign in again before checking in.', 'error'); return false; }
    if (!Number.isInteger(count) || count < 1 || count > guest.partySize - guest.state.arrived) { notify('Choose a valid number of arriving guests.', 'error'); return false; }
    if (!storageReady) {
      try { await api('/api/checkins', { method: 'POST', body: JSON.stringify({guestId: guest.id, partyCheckedIn: count, clientOperationId: crypto.randomUUID(), expectedArrived: guest.state.arrived, expectedUserId:snapshot.user.id}) }); await refresh(); notify(`${guest.name} checked in · Table ${guest.table.number}`); return true; }
      catch (caught) { notify(caught instanceof Error ? caught.message : 'Could not check in. Please retry.', 'error'); return false; }
    }
    try {
      const enqueue = async () => {
        const cached = await readDirectory();
        if (signingOut.current || current.current?.user.id !== snapshot.user.id || cached?.user.id !== snapshot.user.id || Date.parse(snapshot.sessionExpiresAt) <= Date.now()) throw new Error('The signed-in account changed. Sign in again before checking in.');
        const existing = await getOperations(snapshot.user.id);
        if (existing.some(op => op.guestId === guest.id && op.status === 'pending')) throw new Error('This guest already has a check-in waiting to sync.');
        const operation: PendingOperation = { clientOperationId: crypto.randomUUID(), guestId: guest.id, partyCheckedIn: count, expectedArrived: guest.state.arrived, deviceId: await getDeviceId(), userId: snapshot.user.id, timestamp: new Date().toISOString(), status: 'pending' };
        await saveOperation(operation); return operation;
      };
      const operation = navigator.locks ? await navigator.locks.request('ever-after-sync', enqueue) : await enqueue();
      setPending(await getOperations(snapshot.user.id));
      if (navigator.onLine) {
        await flush();
        const remaining = (await getOperations(snapshot.user.id)).find(op => op.clientOperationId === operation.clientOperationId);
        if (remaining?.status === 'conflict') return false;
        notify(remaining ? `${guest.name} saved on this device. Waiting to sync.` : `${guest.name} checked in · Table ${guest.table.number}`, remaining ? 'info' : 'success');
      } else { notify(`${guest.name} saved offline · Table ${guest.table.number}. Will sync when connected.`, 'info'); }
      return true;
    } catch (caught) { notify(caught instanceof Error ? caught.message : 'Couldn’t save this check-in. Keep this guest’s details and try again.', 'error'); return false; }
  }, [flush, notify, refresh, storageReady]);

  const logout = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      if ((await getOperations(current.current?.user.id)).some(op => op.status === 'pending')) { notify('Sync your pending check-ins before signing out.', 'error'); return; }
      const signOut = async () => {
        const userId = current.current?.user.id;
        const operations = await getOperations(userId);
        if (operations.some(op => op.status === 'pending')) { notify('Sync your pending check-ins before signing out.', 'error'); return; }
        await api('/api/auth/logout', { method: 'POST' });
        authGeneration.current++;
        if (fetching.current) await fetching.current;
        try { if (userId) await clearUserData(userId); else await clearDirectory(); }
        catch { setStorageReady(false); }
        finally { setDirectory(null); setPending([]); router.replace('/login'); }
      };
      if (navigator.locks) await navigator.locks.request('ever-after-sync', signOut); else await signOut();
    } catch { notify('Connect to the internet to sign out securely.', 'error'); }
    finally { signingOut.current = false; }
  }, [notify, router, setDirectory]);

  const clearConflict = async (id: string) => { const op = (await getOperations(current.current?.user.id)).find(item => item.clientOperationId === id); if (op?.status === 'conflict') await saveOperation({...op,status:'resolved'}); setPending(await getOperations(current.current?.user.id)); };

  return <Context.Provider value={{data, loading, error, online, syncing, pending, storageReady, notice, refresh, notify, checkIn, logout, clearConflict}}>
    {children}
    {notice && <div className={`toast toast-${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>
      {notice.type === 'success' ? <CheckCircle2 size={21}/> : notice.type === 'error' ? <AlertCircle size={21}/> : <Info size={21}/>}
      <span>{notice.message}</span><button aria-label="Dismiss notification" onClick={() => setNotice(null)}><X size={18}/></button>
    </div>}
  </Context.Provider>;
}
