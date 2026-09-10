import type { Guest, Table, Settings, CheckIn } from '@/lib/data/schemas';

export type SafeUser = { id: string; name: string; username: string; role: 'admin' | 'usher'; entrance: string; active: boolean; email?: string };
export type DisplayCheckIn = CheckIn & { usherName?: string };
export type GuestState = { arrived: number; firstArrival: DisplayCheckIn | null; lastEvent: DisplayCheckIn | null };
export type DirectoryGuest = Guest & { table: Table; state: GuestState };
export type Bootstrap = {
  user: SafeUser; guests: DirectoryGuest[]; tables: Table[]; checkins: DisplayCheckIn[];
  settings: Settings; version: string; syncedAt: string; sessionExpiresAt: string;
};
export type PendingOperation = {
  clientOperationId: string; guestId: string; partyCheckedIn: number; deviceId: string;
  expectedArrived: number; userId: string; timestamp: string;
  status: 'pending' | 'conflict' | 'resolved'; message?: string;
};
