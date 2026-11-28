import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ChevronDown, Clock, Video } from 'lucide-react';
import { conferenceApi } from './conferenceApi';
import { centralDateKey, formatShortDay, formatTime } from './time';
import type { Lead, LeadFeed } from './useLeadFeed';
import { Button, cn } from './ui';
import { WORKFLOW_CHANGED, type WorkflowTask } from './workflowApi';

function PreCallBrief({ lead, sample }: { lead: Lead; sample: boolean }) {
  const [proposal, setProposal] = useState('Checking…');
  const [lastCall, setLastCall] = useState('');
  useEffect(() => {
    if (sample || lead.source !== 'customer') return;
    let alive = true;
    let revision = 0;
    const load = () => {
      const request = ++revision;
      conferenceApi.brief(lead.id).then(result => {
        if (!alive || request !== revision) return;
        setProposal(result.proposal === 'approved' || result.proposal === 'sent' ? 'Ready to review' : result.proposal === 'draft' ? 'Draft · needs approval' : 'No proposal on file');
        setLastCall(result.lastCall ? [result.lastCall.title, result.lastCall.detail].filter(Boolean).join(' · ') : '');
      }).catch(() => { if (alive && request === revision) setProposal('Could not load proposal status'); });
    };
    load();
    window.addEventListener(WORKFLOW_CHANGED, load);
    return () => { alive = false; window.removeEventListener(WORKFLOW_CHANGED, load); };
  }, [lead.id, lead.source, sample]);
  return (
    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-2.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Utility bill</span>
        <p className="m-0 mt-0.5 text-xs font-bold text-slate-200">{lead.bill ? '✓ On file' : 'Ask for bill'}</p>
      </div>
      <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-2.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Proposal</span>
        <p className="m-0 mt-0.5 text-xs font-bold text-slate-200 truncate">{sample ? 'Sample record' : lead.source === 'booking' ? 'Check record' : proposal}</p>
      </div>
      <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-2.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{lastCall ? 'Last call' : 'Customer note'}</span>
        <p className="m-0 mt-0.5 text-xs font-bold text-slate-200 truncate">{lastCall || lead.notes || 'No note on file'}</p>
      </div>
    </div>
  );
}

export default function TodayAgenda({ feed, tasks, tasksReady, openLead, openRoom }: {
  feed: LeadFeed; tasks: WorkflowTask[]; tasksReady: boolean; openLead: (id: string) => void; openRoom: (lead: Lead) => void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const day = centralDateKey(now);
  const entries = feed.leads.filter(lead => {
    if (lead.archived || lead.cancelled || !lead.appointment) return false;
    const time = lead.appointment;
    if (time.length === 10) return time === day;
    return Number.isFinite(Date.parse(time)) && centralDateKey(time) === day;
  }).sort((a,b) => Date.parse(a.appointment!) - Date.parse(b.appointment!));
  const upcoming = entries.find(lead => Date.parse(lead.appointment!) >= now.getTime());
  const current = entries.find(lead => lead.id === selected) || upcoming || entries.at(-1);
  const overdue = tasks.filter(task => !task.done_at && !task.cancelled_at && Date.parse(task.due_at) < now.getTime());

  return (
    <section className="mt-4 rounded-2xl border border-slate-700/60 bg-slate-900/65 p-4 sm:p-5 backdrop-blur-md shadow-lg transition-all" aria-labelledby="today-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/25 shadow-sm">
            <Calendar className="h-4 w-4" />
          </span>
          <h3 id="today-title" className="m-0 text-lg font-bold text-white tracking-tight">Today</h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-800/70 px-3 py-1 text-xs font-semibold text-slate-300">
          <Clock className="h-3.5 w-3.5 text-sky-400" />
          {formatShortDay(now)} · Central
        </span>
      </div>

      {feed.loading ? (
        <p className="m-0 py-4 text-center text-sm text-slate-400">Loading appointments…</p>
      ) : feed.error ? (
        <p className="m-0 py-4 text-center text-sm text-rose-400">Appointments unavailable.</p>
      ) : current ? (
        <div className="mt-3">
          <div className="rounded-xl border border-sky-500/25 bg-sky-950/20 p-4 transition-all">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-sky-400">
                  <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.7)] animate-pulse" />
                  <span>{current === upcoming ? 'Next appointment' : 'Appointment'} · {current.appointment!.length === 10 ? 'Time to confirm' : formatTime(current.appointment!)}</span>
                </div>
                <h4 className="m-0 mt-1 text-base font-bold text-white tracking-tight">{current.name}</h4>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" className="min-h-[38px] px-3.5 text-xs font-semibold rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700 hover:text-white transition-all shadow-sm" onClick={() => openLead(current.id)}>
                  Open record
                </Button>
                {current.source === 'customer' && (
                  <Button className="min-h-[38px] px-3.5 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-md flex items-center gap-1.5 transition-all" onClick={() => openRoom(current)}>
                    <Video className="h-3.5 w-3.5" /> Open room
                  </Button>
                )}
              </div>
            </div>
            <PreCallBrief key={current.source + current.id} lead={current} sample={feed.sample} />
          </div>

          {entries.length > 1 && (
            <label className="mt-3 grid gap-1.5 text-xs font-semibold text-slate-400">
              <span>Today's appointments</span>
              <select
                value={current.id}
                onChange={e => setSelected(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-2 text-sm text-white font-medium focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                {entries.map(entry => (
                  <option key={entry.source + entry.id} value={entry.id}>
                    {entry.appointment!.length === 10 ? 'Time to confirm' : formatTime(entry.appointment!)} · {entry.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <div className="py-4 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>No appointments scheduled today.</span>
        </div>
      )}

      {overdue.length > 0 ? (
        <details className="mt-3.5 border-t border-slate-800/80 pt-3" open>
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-bold text-rose-400">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]" />
              <span>Overdue follow-ups ({overdue.length})</span>
            </span>
            <ChevronDown className="h-4 w-4 text-slate-400 transition-transform" />
          </summary>
          <div className="mt-2 grid gap-1.5">
            {overdue.map(task => (
              <button
                type="button"
                key={task.id}
                onClick={() => openLead(task.lead_id)}
                className="flex min-h-[38px] w-full items-center justify-between rounded-xl px-3 py-1.5 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800/80 transition-colors"
              >
                <span className="truncate">{task.leadName} · {task.title}</span>
                <span className="shrink-0 text-slate-400 font-normal">{formatShortDay(task.due_at)}</span>
              </button>
            ))}
          </div>
        </details>
      ) : (
        <div className="mt-2.5 border-t border-slate-800/60 pt-2 text-[11px] font-medium text-slate-400">
          {tasksReady ? '✓ All follow-ups are on schedule.' : 'Follow-up status unavailable.'}
        </div>
      )}
    </section>
  );
}
