import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { conferenceApi, type ActiveRoom, type JoinInfo } from './conferenceApi';
import { ConferenceRoomButton } from './ConferenceRoomButton';
import type { Lead } from './useLeadFeed';
import { Button, Notice, Spinner } from './ui';
import { classifyConferenceProblem, conferenceProblemCopy } from './conferenceSetup';
import './conference.css';

const ConferenceSheet = lazy(() => import('./ConferenceRoom').then((mod) => ({ default: mod.ConferenceSheet })));

/**
 * Top-level Conference room page. Horace (owner) and Rory (admin) both see it.
 * Sample mode still shows the buttons; a live room starts only after sign-in.
 */
export default function ConferenceDesk({ leads, sample }: { leads: Lead[]; sample: boolean }) {
  const customers = leads.filter((lead) => lead.source === 'customer' && !lead.archived);
  const [rooms, setRooms] = useState<ActiveRoom[]>([]);
  const [note, setNote] = useState<{ title: string; body: string } | null>(null);
  const [pick, setPick] = useState<{ customerId: string; customerName: string; invitePath?: string; join?: JoinInfo } | null>(null);

  const [confirmEnd, setConfirmEnd] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  const roomListVersion = useRef(0);
  const [rejoining, setRejoining] = useState<string | null>(null);
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<string | null>(null);

  useEffect(() => {
    if (!copiedInvite) return;
    const timeout = window.setTimeout(() => setCopiedInvite(null), 2500);
    return () => window.clearTimeout(timeout);
  }, [copiedInvite]);

  async function copyInvite(room: ActiveRoom) {
    const link = `${window.location.origin}${room.invitePath}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInvite(room.invitePath);
    } catch {
      window.prompt('Copy this invite link', link);
    }
  }

  async function rejoinRoom(room: ActiveRoom) {
    setRejoining(room.invitePath);
    setRejoinError(null);
    try {
      const join = await conferenceApi.host(room.customerId, room.invitePath);
      setPick((current) => current ?? {
        customerId: room.customerId,
        customerName: room.customerName,
        invitePath: room.invitePath,
        join,
      });
    } catch (reason) {
      setRejoinError(reason instanceof Error ? reason.message : 'Could not rejoin this room. Try again.');
    } finally {
      setRejoining(null);
    }
  }

  async function endRoom(room: ActiveRoom) {
    setEnding(true);
    setEndError(null);
    try {
      await conferenceApi.end(room.customerId, room.invitePath);
      roomListVersion.current += 1;
      setRooms((current) => current.filter((item) => item.invitePath !== room.invitePath));
      setConfirmEnd(null);
    } catch (reason) {
      setEndError(reason instanceof Error ? reason.message : 'Could not end this room. Try again.');
    } finally {
      setEnding(false);
    }
  }

  useEffect(() => {
    if (sample) return;
    let alive = true;
    const load = () => {
      conferenceApi.status().then((result) => {
        if (!alive) return;
        const problem = classifyConferenceProblem(result);
        setNote(problem ? conferenceProblemCopy(problem, result.error || null) : null);
      }).catch((reason: Error) => {
        if (!alive) return;
        const problem = classifyConferenceProblem({ configured: false, error: reason.message }) || 'livekit';
        setNote(conferenceProblemCopy(problem, reason.message));
      });
      const version = roomListVersion.current;
      conferenceApi.rooms().then((result) => {
        if (alive && version === roomListVersion.current) setRooms(result.rooms);
      }).catch(() => {
        if (alive && version === roomListVersion.current) setRooms([]);
      });
    };
    load();
    const timer = window.setInterval(load, 15_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [sample]);

  return (
    <section aria-label="Conference room" className="pg-conference pg-conference-desk rounded-3xl border border-hub-line p-4 sm:p-6">
      <div className="pg-desk-heading"><div><p className="pg-desk-eyebrow">SUNRUN · THE POWER GENIE</p><h2 className="m-0 text-2xl font-bold tracking-tight text-hub-ink">Your solar conference room</h2></div><img src="/assets/brand/power-genie-icon.png" alt="The Power Genie" width="56" height="56" /></div>
      <p className="m-0 mt-2 max-w-prose text-base leading-relaxed text-hub-soft">
        Pick a customer to start a video room, or join one that is already open. Horace and Rory both use this page.
      </p>
      {sample && (
        <div className="mt-4">
          <Notice tone="info" title="Sample desk">
            The Conference room button is here so you can see where it lives. Sign in to start a real room.
          </Notice>
        </div>
      )}
      {note && (
        <div className="mt-4">
          <Notice tone="warn" title={note.title}>{note.body}</Notice>
        </div>
      )}

      <h3 className="m-0 mt-8 text-lg font-bold text-hub-ink">Open rooms</h3>
      {rejoinError && <div className="mt-3"><Notice tone="error">{rejoinError}</Notice></div>}
      {sample || rooms.length === 0 ? (
        <p className="m-0 mt-2 text-base text-hub-soft">No rooms open right now.</p>
      ) : (
        <ul className="m-0 mt-3 grid list-none gap-3 p-0">
          {rooms.map((room) => {
            const lead = customers.find((item) => item.id === room.customerId) || leads.find((item) => item.id === room.customerId);
            return (
              <li key={room.invitePath} className="flex flex-col gap-3 rounded-2xl border border-hub-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="m-0 text-lg font-bold text-hub-ink">{room.customerName}</p>
                  <p className="m-0 mt-1 text-base text-hub-soft">Room is open</p>
                </div>
                {confirmEnd === room.invitePath ? (
                  <div className="grid gap-2">
                    <p className="m-0 text-sm text-hub-soft">End the call for everyone and close the invite?</p>
                    {endError && <Notice tone="error">{endError}</Notice>}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="danger" disabled={ending} onClick={() => void endRoom(room)}>
                        {ending ? 'Ending room…' : 'Confirm end room'}
                      </Button>
                      <Button type="button" variant="ghost" disabled={ending} onClick={() => setConfirmEnd(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="accent"
                      disabled={ending || rejoining !== null}
                      onClick={() => void rejoinRoom(room)}
                    >
                      {rejoining === room.invitePath ? 'Rejoining…' : 'Rejoin'}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => void copyInvite(room)}>
                      <span aria-live="polite">{copiedInvite === room.invitePath ? 'Invite copied' : 'Copy invite'}</span>
                    </Button>
                    {lead && <ConferenceRoomButton onClick={() => setPick({ customerId: lead.id, customerName: lead.name, invitePath: room.invitePath })} />}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={ending || rejoining !== null}
                      aria-label={`End room for ${room.customerName}`}
                      onClick={() => { setEndError(null); setConfirmEnd(room.invitePath); }}
                    >
                      End room
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="m-0 mt-8 text-lg font-bold text-hub-ink">Choose a customer</h3>
      {customers.length === 0 ? (
        <p className="m-0 mt-2 text-base text-hub-soft">No customers yet. Add one on the Customers tab, then start a room from here.</p>
      ) : (
        <ul className="m-0 mt-3 grid list-none gap-3 p-0">
          {customers.map((lead) => (
            <li key={lead.id} className="flex flex-col gap-3 rounded-2xl border border-hub-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="m-0 text-lg font-bold text-hub-ink">{lead.name}</p>
                <p className="m-0 mt-1 text-base text-hub-soft">{lead.address || 'No address yet'}</p>
              </div>
              <ConferenceRoomButton className="w-full sm:w-auto" onClick={() => setPick({ customerId: lead.id, customerName: lead.name })} />
            </li>
          ))}
        </ul>
      )}

      {pick && (
        <Suspense fallback={null}>
          <ConferenceSheet
            customerId={pick.customerId}
            customerName={pick.customerName}
            initialInvitePath={pick.invitePath}
            initialJoin={pick.join}
            sample={sample}
            onClose={() => setPick(null)}
          />
        </Suspense>
      )}
    </section>
  );
}
