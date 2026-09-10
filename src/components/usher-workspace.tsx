'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, X, ArrowRight, ArrowLeft, Check, CheckCircle2, Clock3, Users, Star, MapPin, Heart, ChevronDown, ChevronRight, RefreshCw, Wifi, WifiOff, Smartphone, ShieldCheck, CircleHelp, AlertCircle, LayoutGrid, List, Download, Minus, Plus, Undo2 } from 'lucide-react';
import { AppShell } from './app-shell';
import { Botanical } from './brand';
import { useReception } from './reception-provider';
import { makeGuestSearch } from '@/lib/search';
import { api } from '@/lib/api-client';
import type { DirectoryGuest, PendingOperation } from '@/lib/client-types';

function timeLabel(value: string | undefined, timezone = 'Africa/Kampala') {
  return value ? new Date(value).toLocaleTimeString('en-GB', {hour: 'numeric', minute: '2-digit', hour12: true, timeZone: timezone}) : '—';
}
function initials(name: string) { return name.split(' ').map(part => part[0]).slice(0,2).join(''); }

export function UsherWorkspace() {
  const pathname = usePathname();
  const section = pathname.split('/')[2] || 'search';
  return <AppShell><>{section === 'recent' ? <RecentPage/> : section === 'tables' ? <TableGuide/> : section === 'sync' ? <SyncPage/> : section === 'guest' ? <GuestPage id={decodeURIComponent(pathname.split('/')[3] || '')}/> : <SearchPage/>}</></AppShell>;
}

function GuestCard({guest, operation, onOpen, onCheck, busy}: {guest: DirectoryGuest; operation?: PendingOperation; onOpen: () => void; onCheck: () => void; busy: boolean}) {
  const complete = guest.state.arrived >= guest.partySize;
  const waiting = operation?.status === 'pending';
  return <article className={`guest-card ${complete ? 'guest-card-arrived' : ''}`}>
    <div className="guest-card-main"><div className="guest-identity"><div className="guest-overline"><span className={`guest-avatar avatar-${guest.name.length % 4}`}>{initials(guest.name)}</span>{guest.vip && <span className="vip-badge"><Star size={11} fill="currentColor"/>VIP</span>}</div><button className="guest-name" onClick={onOpen}>{guest.name}</button><div className="guest-meta"><span>{guest.category || 'Wedding guest'}</span><span className="meta-dot">·</span><span><Users size={13}/>{guest.partySize === 1 ? '1 guest' : `Party of ${guest.partySize}`}</span></div></div><button className={`table-badge ${guest.table.number.length > 3 ? 'table-badge-long' : ''}`} onClick={onOpen} aria-label={`View ${guest.name}, table ${guest.table.number}`}><span>TABLE</span><strong>{guest.table.number.padStart(2,'0')}</strong><small>{guest.table.name || 'View details'}<ChevronRight size={11}/></small></button></div>
    <div className="guest-card-footer"><span className={`guest-status ${waiting ? 'status-pending' : complete ? 'status-arrived' : ''}`}>{waiting ? <Clock3 size={14}/> : complete ? <CheckCircle2 size={14}/> : <span className="waiting-dot"/>}{waiting ? 'Pending sync' : complete ? 'Checked in' : guest.state.arrived > 0 ? `${guest.state.arrived} of ${guest.partySize} arrived` : 'Awaiting arrival'}</span>{complete ? <button className="card-details" onClick={onOpen}>View details<ArrowRight size={14}/></button> : <button className="checkin-button" disabled={busy || waiting} onClick={onCheck}>{busy ? <span className="spinner"/> : <Check size={15}/>}<span>{waiting ? 'Saved offline' : guest.partySize > 1 ? 'Check in party' : 'Check in'}</span></button>}</div>
  </article>;
}

function SearchPage() {
  const {data, pending, checkIn, online, storageReady} = useReception();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [category, setCategory] = useState('all');
  const [limit, setLimit] = useState(8);
  const [list, setList] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const search = useMemo(() => makeGuestSearch(data?.guests ?? []), [data?.guests]);
  const results = useMemo(() => search(query).filter(guest => (category === 'all' || guest.category === category) && (filter === 'all' || (filter === 'waiting' && guest.state.arrived < guest.partySize) || (filter === 'arrived' && guest.state.arrived >= guest.partySize) || (filter === 'vip' && guest.vip))), [search, query, category, filter]);
  useEffect(() => { setLimit(8); }, [query, category, filter]);
  useEffect(() => {
    searchRef.current?.focus({preventScroll: true});
    const focus = (event: KeyboardEvent) => { if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)) { event.preventDefault(); searchRef.current?.focus(); } };
    window.addEventListener('keydown', focus); return () => window.removeEventListener('keydown', focus);
  }, []);
  const closeDetail = useCallback(() => { setSelected(null); searchRef.current?.focus({preventScroll:true}); }, []);
  if (!data) return null;
  const arrived = data.guests.reduce((sum, guest) => sum + guest.state.arrived, 0);
  const expected = data.guests.reduce((sum, guest) => sum + guest.partySize, 0);
  const recent = data.checkins.filter(event => event.usherId === data.user.id && event.event === 'CHECK_IN').slice(-3).reverse();
  async function directCheck(guest: DirectoryGuest) {
    if (guest.partySize > 1) { setSelected(guest.id); return; }
    setBusy(guest.id);
    const success = await checkIn(guest, 1);
    setBusy(null);
    if (success) searchRef.current?.focus({preventScroll:true});
  }
  return <>
    <section className={`welcome-heading ${query ? 'is-searching' : ''}`}><div><p className="eyebrow"><span className="tiny-flower">✳</span> EVERY GUEST BELONGS</p><h1>A warm welcome starts here.</h1><p>Find a guest, find their table, and let the celebration begin.</p></div><div className="welcome-date"><Heart size={15}/><span>{data.settings.coupleNames || data.settings.eventName}</span></div></section>
    <div className="search-layout"><div className="directory-column">
      <section className={`search-panel ${query ? 'is-searching' : ''}`} aria-label="Find a wedding guest"><label htmlFor="guest-search" className="search-label">Who are we welcoming?</label><div className="search-field"><Search size={23}/><input id="guest-search" ref={searchRef} autoComplete="off" autoCorrect="off" spellCheck={false} type="search" placeholder="Search a name, family, or phone…" value={query} onChange={event => setQuery(event.target.value)}/>{query ? <button className="icon-button" aria-label="Clear search" onClick={() => {setQuery(''); searchRef.current?.focus();}}><X size={18}/></button> : <kbd>/</kbd>}</div><div className="search-helper"><span><ShieldCheck size={14}/>{storageReady ? 'Guest list saved on this device' : 'Connected guest directory'}</span><span>Partial names & spelling variations work, too</span></div></section>
      <div className="directory-heading"><div><h2>{query ? 'Search results' : 'Guest directory'} <span>{query ? results.length : data.guests.length}</span></h2><p>{query ? <>Matching invitations for “{query}”</> : <><strong>{arrived}</strong> of {expected} guests welcomed</>}</p></div><div className="view-switch" aria-label="Guest view"><button className={!list ? 'active' : ''} aria-label="Grid view" aria-pressed={!list} onClick={() => setList(false)}><LayoutGrid size={16}/></button><button className={list ? 'active' : ''} aria-label="List view" aria-pressed={list} onClick={() => setList(true)}><List size={17}/></button></div></div>
      <div className="directory-toolbar"><div className="filter-tabs" aria-label="Filter guests">{[['all','All guests'],['waiting','Awaiting'],['arrived','Checked in'],['vip','VIP']].map(([value, label]) => <button key={value} className={filter === value ? 'filter-active' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'vip' && <Star size={13}/>} {label}</button>)}</div><label className="category-select"><span className="sr-only">Guest category</span><select value={category} onChange={event => setCategory(event.target.value)}><option value="all">All categories</option>{Array.from(new Set(data.guests.map(guest => guest.category))).filter(Boolean).sort().map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={13}/></label></div>
      <p className="sr-only" role="status">{results.length} matching invitations</p>
      {results.length ? <div className={`guest-grid ${list ? 'guest-grid-list' : ''}`}>{results.slice(0,limit).map(guest => <GuestCard key={guest.id} guest={guest} operation={pending.find(op => op.guestId === guest.id && op.status === 'pending')} onOpen={() => setSelected(guest.id)} onCheck={() => void directCheck(guest)} busy={busy === guest.id}/>)}</div> : <div className="empty-state"><span className="empty-icon"><Search size={28}/></span><h3>No guest found just yet.</h3><p>Try a surname, nickname, or family name.<br/>A shorter search can help find the right person.</p><div className="flex flex-wrap justify-center gap-2"><button className="button button-primary" onClick={() => {setQuery('');setFilter('all');setCategory('all');searchRef.current?.focus();}}>Search again</button><button className="button button-secondary" onClick={() => setHelp(true)}>Ask the help desk</button></div></div>}
      <div className="directory-bottom"><span>Showing {Math.min(limit,results.length)} of {results.length} invitations</span>{limit < results.length && <button onClick={() => setLimit(limit + 12)}>Show more guests<ChevronDown size={15}/></button>}</div>
    </div>
    <aside className="welcome-aside"><div className="welcome-note"><Botanical className="note-botanical"/><span className="note-overline">TODAY, WE CELEBRATE</span><h2>{data.settings.coupleNames?.split('&').map((name, index) => <span key={name}>{index > 0 && <em>&</em>}{name.trim()}</span>) || data.settings.eventName}</h2><div className="note-line"/><p>{data.settings.welcomeMessage || 'A room full of our favourite people. A day full of love.'}</p><span className="note-footer"><Heart size={12}/> A PLACE FOR EVERYONE</span></div>
      <section className="recent-panel"><div className="aside-heading"><h3>Your latest welcomes</h3><Clock3 size={17}/></div>{recent.length ? recent.map(event => { const guest = data.guests.find(item => item.id === event.guestId); return guest ? <button className="recent-item" key={event.id} onClick={() => setSelected(guest.id)}><span className="recent-tick"><Check size={14}/></span><span><strong>{guest.name}</strong><small>Table {guest.table.number} <span>·</span> {timeLabel(event.timestamp,data.settings.timezone)}</small></span></button> : null; }) : <p className="aside-empty">Your first welcome is waiting.<br/>Check-ins will appear here.</p>}<Link href="/usher/recent" className="aside-link">View recent check-ins<ArrowRight size={15}/></Link></section>
      <div className="offline-note"><span className="offline-note-icon">{online ? <Wifi size={19}/> : <WifiOff size={19}/>}</span><div><strong>{online ? 'Ready, even offline.' : 'Your desk is still open.'}</strong><p>{online ? 'Your guest list goes with you, even when the connection doesn’t.' : 'Keep welcoming guests. We’ll sync your check-ins when you reconnect.'}</p><Link href="/usher/sync">Device & sync status<ArrowRight size={13}/></Link></div></div>
      <button className="help-link" onClick={() => setHelp(true)}><CircleHelp size={15}/>Need a hand with a guest?</button>
    </aside></div>
    {selected && <GuestDialog id={selected} onClose={closeDetail}/>}
    {help && <Modal title="A little help with their welcome" onClose={() => setHelp(false)}><div className="help-content"><span className="empty-icon"><Heart size={25}/></span><p>Ask the guest for another name on the invitation, a family name, or the last digits of their phone number.</p><p>If their invitation still doesn’t appear, direct them to the event coordinator or help desk for a seating assignment. Keep their party together while you check.</p><button className="button button-primary" onClick={() => {setHelp(false);searchRef.current?.focus();}}>Back to guest lookup<ArrowRight size={16}/></button></div></Modal>}
  </>;
}

function Modal({title, children, onClose}: {title:string;children:React.ReactNode;onClose:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="guest-dialog" onCancel={onClose} onClick={event => { if(event.target === event.currentTarget) onClose(); }} aria-label={title}><div className="dialog-top"><span>{title}</span><button className="icon-button" aria-label="Close guest details" onClick={onClose}><X size={20}/></button></div>{children}</dialog>;
}
function GuestDialog({id,onClose}:{id:string;onClose:()=>void}) { return <Modal title="Guest details" onClose={onClose}><GuestDetails id={id} afterCheck={onClose}/></Modal>; }
function GuestPage({id}:{id:string}) { const router = useRouter();return <><Link href="/usher/search" className="back-link"><ArrowLeft size={17}/>Back to guest lookup</Link><div className="guest-detail-page"><GuestDetails id={id} afterCheck={() => router.push('/usher/search')}/></div></>; }

function GuestDetails({id,afterCheck}:{id:string;afterCheck:()=>void}) {
  const {data,pending,checkIn,refresh,notify} = useReception();
  const guest = data?.guests.find(item => item.id === id);
  const remaining = guest ? Math.max(0,guest.partySize - guest.state.arrived) : 0;
  const [count,setCount] = useState(remaining);
  const [busy,setBusy] = useState(false);
  const [reversing,setReversing] = useState(false);
  const [reason,setReason] = useState('');
  useEffect(() => setCount(remaining),[remaining]);
  if (!guest || !data) return <div className="empty-state"><h2>Guest not available.</h2><p>Refresh the guest list or ask your event administrator.</p></div>;
  const operation = pending.find(op => op.guestId === id && op.status === 'pending');
  const events = data.checkins.filter(event => event.guestId === id);
  const reversedIds = new Set(events.filter(event => event.event === 'CHECK_IN_REVERSED').map(event => event.reversesEventId));
  const lastActive = events.filter(event => event.event === 'CHECK_IN' && !reversedIds.has(event.id)).at(-1);
  const canReverse = data.user.role === 'admin' || data.settings.allowUsherCheckInReversal;
  async function submit() { setBusy(true);if (await checkIn(guest!, count)) afterCheck();setBusy(false); }
  async function reverse() {
    if (!lastActive) return;
    setBusy(true);
    try { await api(`/api/checkins/${lastActive.id}/reverse`, {method:'POST',body:JSON.stringify({reason,clientOperationId:crypto.randomUUID()})});await refresh();setReversing(false);notify('Check-in reversed. The original arrival stays in the history.'); }
    catch(caught) {notify(caught instanceof Error ? caught.message : 'Could not reverse check-in.','error');}
    finally {setBusy(false);}
  }
  return <div className="guest-detail-content"><div className="detail-heading"><span className={`guest-avatar avatar-${guest.name.length % 4}`}>{initials(guest.name)}</span>{guest.vip && <span className="vip-badge"><Star size={12} fill="currentColor"/>VIP GUEST</span>}<h2>{guest.name}</h2><p>{guest.category} <span>·</span> {guest.partySize === 1 ? '1 guest' : `Party of ${guest.partySize}`}</p></div>
    <div className={`detail-table ${guest.table.number.length > 6 ? 'detail-table-long' : ''}`}><span>YOUR TABLE</span><strong>{guest.table.number.padStart(2,'0')}</strong><h3>{guest.table.name}</h3>{guest.table.location && <p><MapPin size={15}/>{guest.table.location}</p>}</div>
    {(guest.notes || guest.table.notes) && <div className="guest-note"><Heart size={17}/><div><strong>A little detail to remember</strong><p>{[guest.notes, guest.table.notes].filter(Boolean).join(' ')}</p></div></div>}
    {guest.aliases.length > 0 && <p className="detail-aliases"><span>Also on the invitation</span>{guest.aliases.join(' · ')}</p>}
    {guest.phone && <p className="detail-aliases"><span>Contact</span>{guest.phone}</p>}
    <div className="party-summary"><span>Reserved<strong>{guest.partySize}</strong></span><span>Arrived<strong>{guest.state.arrived}</strong></span><span>Still to come<strong>{remaining}</strong></span></div>
    {remaining > 0 && !operation ? <><div className="arrival-count"><div><strong>{data.settings.allowPartialPartyCheckIn && remaining > 1 ? 'How many are arriving?' : 'Ready to welcome them?'}</strong><p>{data.settings.allowPartialPartyCheckIn ? 'Check in the whole party, or just those here.' : 'The whole remaining party will be checked in.'}</p></div>{data.settings.allowPartialPartyCheckIn && remaining > 1 && <div className="number-stepper"><button aria-label="One fewer guest" onClick={() => setCount(Math.max(1,count-1))} disabled={count<=1}><Minus size={16}/></button><output aria-live="polite">{count}</output><button aria-label="One more guest" onClick={() => setCount(Math.min(remaining,count+1))} disabled={count>=remaining}><Plus size={16}/></button></div>}</div><button className="button button-primary detail-checkin" disabled={busy} onClick={() => void submit()}>{busy ? <span className="spinner spinner-light"/> : <CheckCircle2 size={20}/>}Check in {count} {count === 1 ? 'guest' : 'guests'}<ArrowRight size={18}/></button></> : <div className={`detail-success ${operation ? 'detail-pending' : ''}`}>{operation ? <Clock3 size={22}/> : <CheckCircle2 size={22}/>}<div><strong>{operation ? 'Check-in saved on this device' : 'They’re here. Let the celebration begin.'}</strong><p>{operation ? 'Waiting to sync when connected.' : `Checked in at ${timeLabel(guest.state.lastEvent?.timestamp,data.settings.timezone)}${guest.state.lastEvent?.usherName ? ' by ' + guest.state.lastEvent.usherName : ''}`}</p></div></div>}
    {canReverse && lastActive && !operation && !reversing && <button className="reverse-link" onClick={() => setReversing(true)}><Undo2 size={14}/>Reverse latest check-in</button>}
    {reversing && <div className="reversal-form"><strong>Reverse this arrival?</strong><p>This removes {lastActive?.partyCheckedIn} from the arrived count and preserves the event history.</p><label className="field"><span>Reason {data.settings.requireReversalReason ? '(required)' : '(optional)'}</span><input className="input" value={reason} onChange={event => setReason(event.target.value)} placeholder="For example, checked in the wrong guest" maxLength={500}/></label><div className="flex gap-2"><button className="button button-danger" disabled={busy || (data.settings.requireReversalReason && !reason.trim())} onClick={() => void reverse()}>Confirm reversal</button><button className="button button-secondary" onClick={() => setReversing(false)}>Keep check-in</button></div></div>}
  </div>;
}

function RecentPage() {
  const {data,pending} = useReception();
  const [selected,setSelected] = useState<string|null>(null);
  if (!data) return null;
  const recent = data.checkins.filter(event => event.usherId === data.user.id).slice().reverse();
  return <><PageHeading eyebrow="YOUR LITTLE MOMENTS" title="Every welcome, remembered." subtitle="Your recent arrivals, all in one place."/><section className="panel activity-panel">{pending.filter(op => op.status === 'pending').map(op => <div className="activity-row" key={op.clientOperationId}><span className="activity-icon pending-icon"><Clock3 size={20}/></span><div><strong>{data.guests.find(g=>g.id===op.guestId)?.name || op.guestId}</strong><p>{op.partyCheckedIn} arriving · Pending sync</p></div><span>{timeLabel(op.timestamp,data.settings.timezone)}</span></div>)}{recent.length ? recent.slice(0,100).map(event => {const guest=data.guests.find(g=>g.id===event.guestId);return <button className="activity-row" key={event.id} onClick={()=>setSelected(event.guestId)}><span className="activity-icon">{event.event==='CHECK_IN' ? <CheckCircle2 size={21}/> : <Undo2 size={21}/>}</span><span><strong>{guest?.name || 'Inactive guest'}</strong><small>{event.event==='CHECK_IN' ? `${event.partyCheckedIn} welcomed` : 'Check-in reversed'} · {event.entrance}</small></span><span className="activity-table">TABLE <strong>{guest?.table.number || '—'}</strong></span><span className="activity-time">{timeLabel(event.timestamp,data.settings.timezone)}</span><ChevronRight size={16}/></button>;}) : <div className="empty-state"><Clock3 size={30}/><h3>Your first welcome is waiting.</h3><p>Guests you check in will appear here.</p><Link href="/usher/search" className="button button-primary">Find a guest<ArrowRight size={16}/></Link></div>}</section>{selected && <GuestDialog id={selected} onClose={()=>setSelected(null)}/>}</>;
}
function TableGuide() {
  const {data} = useReception();
  const [selected,setSelected] = useState<string|null>(null);
  const [guest,setGuest] = useState<string|null>(null);
  if (!data) return null;
  return <><PageHeading eyebrow="A PLACE FOR EVERYONE" title="Good company. Beautiful tables." subtitle="Find a table, its location, and the guests who belong there."/><div className="table-guide-grid">{data.tables.filter(table=>table.active).map(table=>{const guests=data.guests.filter(g=>g.tableId===table.id);const allocated=guests.reduce((n,g)=>n+g.partySize,0);const arrived=guests.reduce((n,g)=>n+g.state.arrived,0);return <button key={table.id} className={`guide-card ${allocated>table.capacity?'guide-overcapacity':''}`} onClick={()=>setSelected(table.id)}><span className="guide-label">TABLE</span><strong className={table.number.length>6?'guide-long':''}>{table.number.padStart(2,'0')}</strong><h2>{table.name || 'Wedding guests'}</h2><p><MapPin size={14}/>{table.location || 'Reception area'}</p><div className="guide-progress"><span style={{width:`${Math.min(100,allocated ? arrived/allocated*100:0)}%`}}/></div><div className="guide-footer"><span>{arrived} of {allocated} arrived</span><span>{table.capacity} seats<ChevronRight size={14}/></span></div>{allocated>table.capacity&&<span className="capacity-warning"><AlertCircle size={13}/>Check seating with the coordinator</span>}</button>;})}</div>{selected&&<Modal title={`Table ${data.tables.find(t=>t.id===selected)?.number} · Guest list`} onClose={()=>setSelected(null)}><div className="table-guest-list">{data.guests.filter(g=>g.tableId===selected).map(g=><button key={g.id} className="activity-row" onClick={()=>{setSelected(null);setGuest(g.id);}}><span className="guest-avatar">{initials(g.name)}</span><span><strong>{g.name}</strong><small>{g.partySize} reserved · {g.state.arrived} arrived</small></span><ChevronRight size={18}/></button>)}{!data.guests.some(g=>g.tableId===selected)&&<div className="empty-state">No guests assigned yet.</div>}</div></Modal>}{guest&&<GuestDialog id={guest} onClose={()=>setGuest(null)}/>}</>;
}
function SyncPage() {
  const {data,online,syncing,pending,storageReady,refresh,notify,clearConflict} = useReception();
  const [install,setInstall] = useState<BeforeInstallPromptEvent|null>(null);
  useEffect(()=>{const listener=(event:Event)=>{event.preventDefault();setInstall(event as BeforeInstallPromptEvent);};window.addEventListener('beforeinstallprompt',listener);return()=>window.removeEventListener('beforeinstallprompt',listener);},[]);
  if (!data) return null;
  return <><PageHeading eyebrow="CONFIDENCE IN EVERY CONNECTION" title="Your reception desk, ready." subtitle="Keep welcoming guests, even when the Wi-Fi takes a little break."/><div className="sync-grid"><section className="panel sync-card"><span className="sync-hero-icon">{online?<Wifi size={29}/>:<WifiOff size={29}/>}</span><span className="eyebrow">THIS DEVICE</span><h2>{online?'Connected & up to date':'Working offline'}</h2><p>{online?'Your guest list is ready to go wherever you do.':'Search your saved list. Arrivals are safely queued on this device.'}</p><dl className="sync-details"><div><dt>Local guest directory</dt><dd>{storageReady?<><CheckCircle2 size={15}/>{data.guests.length} invitations saved</>:'Storage unavailable'}</dd></div><div><dt>Last refreshed</dt><dd>{timeLabel(data.syncedAt,data.settings.timezone)}</dd></div><div><dt>Waiting to sync</dt><dd>{pending.filter(op=>op.status==='pending').length} check-ins</dd></div><div><dt>Offline session available until</dt><dd>{timeLabel(data.sessionExpiresAt,data.settings.timezone)}</dd></div></dl><button className="button button-primary" disabled={!online||syncing} onClick={()=>void refresh().then(()=>notify('Your guest list is refreshed.'))}><RefreshCw size={17} className={syncing?'spin':''}/>{syncing?'Synchronizing…':'Refresh guest list'}</button></section><section className="panel sync-card install-card"><span className="sync-hero-icon"><Smartphone size={29}/></span><span className="eyebrow">ONE LESS THING TO THINK ABOUT</span><h2>A home on your home screen.</h2><p>Add Ever After to your phone for a quick, app-like experience.</p><ol><li>Open your browser’s share or menu button.</li><li>Choose <strong>Add to Home Screen</strong> or <strong>Install app</strong>.</li><li>Open the app and refresh the guest list before arrivals.</li></ol>{install&&<button className="button button-secondary" onClick={()=>void install.prompt().then(()=>setInstall(null))}><Download size={17}/>Install Ever After</button>}<p className="install-note"><ShieldCheck size={16}/>Only this event’s guest directory is saved. Signing out clears it from your device.</p></section></div><section className="panel sync-history"><h2>Sync history <span>{pending.length}</span></h2><p>Pending arrivals and conflicts that need a second look.</p>{pending.length ? pending.map(op=><div key={op.clientOperationId} className="sync-operation"><span className={op.status==='pending'?'pending-icon':'conflict-icon'}>{op.status==='pending'?<Clock3 size={21}/>:<AlertCircle size={21}/>}</span><div><strong>{data.guests.find(g=>g.id===op.guestId)?.name || op.guestId}</strong><p>{op.status==='pending'?`${op.partyCheckedIn} guest(s) saved · Waiting for connection`:op.message}</p><small>{timeLabel(op.timestamp,data.settings.timezone)} · {op.status==='pending'?'Pending':op.status==='resolved'?'Reviewed conflict':'Needs review'}</small></div>{op.status==='conflict'&&<button className="button button-secondary" onClick={()=>void clearConflict(op.clientOperationId)}>Mark reviewed</button>}</div>):<div className="sync-clear"><CheckCircle2 size={24}/><strong>All caught up.</strong><span>No check-ins are waiting to sync.</span></div>}</section></>;
}
type BeforeInstallPromptEvent = Event & { prompt:()=>Promise<void> };
function PageHeading({eyebrow,title,subtitle}:{eyebrow:string;title:string;subtitle:string}) {return <section className="page-heading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{subtitle}</p></section>;}
