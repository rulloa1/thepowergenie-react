import { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Mail, Phone, Users } from 'lucide-react';
import { billingMonths, previousBillingMonth } from '../../supabase/functions/_shared/billing-months';
import type { Lead } from './useLeadFeed';
import { ownerEmailLabel } from './ownerEmailLabel';
import { formatDateTime } from './time';
import { referralFromNote } from './bookingReferral';
import ReferralPayout from './ReferralPayout';
import ReferralCredit from './ReferralCredit';
import { Button, cn } from './ui';

export function intakeGaps(lead: Lead, now = new Date()) {
  const known = new Set((lead.usageHistory || []).filter(p => Number.isFinite(p.kwh) && p.kwh >= 0).map(p => p.month));
  const count = Math.max(...[previousBillingMonth(now), now.toISOString().slice(0, 7)].map(end =>
    billingMonths(end).filter(month => known.has(month)).length));
  const missing: string[] = [];
  if (!lead.name.trim() || lead.name === 'Unnamed lead') missing.push('name');
  if ((lead.phone || '').replace(/\D/g, '').length < 10) missing.push('phone');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email || '')) missing.push('email');
  if (!lead.address?.trim()) missing.push('service address');
  if (!lead.bill) missing.push('utility bill');
  if (count < 12) missing.push('electric usage (' + count + '/12 months)');
  return missing;
}

export default function IntakeDesk({ leads, openLead }: { leads: Lead[]; openLead: (id: string) => void }) {
  const [filter, setFilter] = useState('missing');
  const [rep, setRep] = useState('');
  const [state, setState] = useState('');
  const [territory, setTerritory] = useState('');
  const [source, setSource] = useState('');
  const [copied, setCopied] = useState(false);
  const [limit, setLimit] = useState(5);
  const rows = useMemo(() => leads.filter(l => !l.cancelled && !l.archived).map(lead => {
    const fallback = referralFromNote(lead.source === 'booking' ? lead.notes : null);
    return { lead, missing: intakeGaps(lead), rep: lead.referralRep || fallback.rep || lead.sourceLabel,
      state: lead.referralState || fallback.state };
  }), [leads]);
  const sources = [...new Set(rows.map(row => row.rep))].sort();
  const group = rows.filter(row => (!source || source === row.rep) && (!territory || territory === row.state));
  const list = group.filter(({missing}) => filter === 'missing' ? missing.length > 0 : !missing.length);
  // Referral links open the full homepage with the booking form embedded, tagged with the referrer.
  const link = new URL('/', window.location.origin);
  if (rep.trim()) link.searchParams.set('ref', rep.trim());
  if (state.length === 2) link.searchParams.set('state', state);

  return (
    <section className="mt-4 rounded-2xl border border-slate-700/60 bg-slate-900/65 p-4 sm:p-5 backdrop-blur-md shadow-lg transition-all" aria-label="Intake desk">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/25 shadow-sm">
            <Users className="h-4 w-4" />
          </span>
          <h3 className="m-0 text-lg font-bold text-white tracking-tight">Referral Intake</h3>
        </div>
        <a className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300 hover:underline" href="/book" target="_blank" rel="noreferrer">
          <span>Open website schedule</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      <div className="my-3.5 flex flex-wrap items-end gap-2.5">
        <div className="flex gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/60 p-1">
          {['missing', 'ready'].map(value => {
            const isSelected = filter === value;
            const count = group.filter(row => value === 'missing' ? row.missing.length > 0 : !row.missing.length).length;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => { setFilter(value); setLimit(5); }}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all',
                  isSelected
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', value === 'missing' ? 'bg-amber-400' : 'bg-emerald-400')} />
                <span>{value === 'missing' ? 'Needs follow-up' : 'Complete intake'}</span>
                <span className="text-[11px] font-bold text-slate-300 opacity-80">({count})</span>
              </button>
            );
          })}
        </div>

        <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
          <span>Referral source</span>
          <select
            value={source}
            onChange={e => { setSource(e.target.value); setLimit(5); }}
            className="rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-white focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          >
            <option value="">All sources</option>
            {sources.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>

        <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
          <span>Referral state</span>
          <select
            value={territory}
            onChange={e => { setTerritory(e.target.value); setLimit(5); }}
            className="rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-white focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          >
            <option value="">All states</option>
            {Array.from(new Set(rows.map(r => r.state).filter((s): s is string => !!s))).sort().map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
      </div>

      {!list.length ? (
        <p className="m-0 py-6 text-center text-sm text-slate-400">No matching records in this view.</p>
      ) : (
        <div className="grid gap-2">
          {list.slice(0, limit).map(({ lead, missing, rep, state }) => (
            <div
              key={lead.source + lead.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/40 p-3.5 hover:border-slate-700/90 hover:bg-slate-950/70 transition-all"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <button
                    type="button"
                    className="text-left text-sm font-bold text-white hover:text-sky-400 transition-colors"
                    onClick={() => openLead(lead.id)}
                  >
                    {lead.name}
                  </button>
                  <span className="text-xs font-semibold text-slate-400">
                    {[rep, state].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <p className={cn('m-0 mt-1 text-xs font-medium', missing.length ? 'text-amber-400' : 'text-emerald-400')}>
                  {missing.length ? '⚠️ Still needed: ' + missing.join(', ') : '✓ Contact details, bill and 12 months of usage on file.'}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-400">
                  <span>{lead.appointment ? 'Scheduled · ' + (lead.appointment.length === 10 ? lead.appointment : formatDateTime(lead.appointment) + ' CT') : 'No appointment on record'}</span>
                  {lead.source === 'booking' && <span>Owner email · {ownerEmailLabel(lead.ownerEmailStatus)}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {lead.phone && (
                  <a
                    href={'tel:' + lead.phone}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:bg-slate-700 hover:text-white transition-all shadow-sm"
                  >
                    <Phone className="h-3 w-3 text-sky-400" />
                    <span>Call</span>
                  </a>
                )}
                {lead.email && (
                  <a
                    href={'mailto:' + lead.email}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:bg-slate-700 hover:text-white transition-all shadow-sm"
                  >
                    <Mail className="h-3 w-3 text-amber-400" />
                    <span>Email</span>
                  </a>
                )}
                {lead.source === 'booking' && lead.referralRep && lead.address && (
                  <ReferralCredit id={lead.id} rep={lead.referralRep} />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {list.length > limit && (
        <div className="mt-3 text-center">
          <Button variant="ghost" className="min-h-[38px] px-4 text-xs font-semibold rounded-xl border border-slate-700 text-slate-300 hover:text-white" onClick={() => setLimit(limit + 10)}>
            Show more ({list.length - limit} remaining)
          </Button>
        </div>
      )}

      <details className="mt-4 border-t border-slate-800/80 pt-3">
        <summary className="cursor-pointer text-xs font-bold text-slate-300 hover:text-white transition-colors">
          Create a referral link
        </summary>
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
            <span>Rep name or code</span>
            <input
              maxLength={64}
              value={rep}
              onChange={e => { setRep(e.target.value.replace(/[^a-zA-Z0-9 _.-]/g, '')); setCopied(false); }}
              className="rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-white focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </label>
          <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
            <span>State code</span>
            <input
              maxLength={2}
              placeholder="TX"
              value={state}
              onChange={e => { setState(e.target.value.toUpperCase().replace(/[^A-Z]/g, '')); setCopied(false); }}
              className="rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-white focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </label>
        </div>
        {rep.trim() && state.length !== 1 && (
          <ReferralPayout key={JSON.stringify([rep.trim().toLowerCase(), state])} referralKey={rep.trim().toLowerCase()} state={state} />
        )}
        <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
          <input
            className="flex-1 rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-1.5 text-xs font-mono text-slate-300 select-all"
            aria-label="Referral link"
            readOnly
            value={link.href}
            onFocus={e => e.target.select()}
          />
          <Button
            variant="ghost"
            disabled={!rep.trim() || state.length === 1}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link.href);
                setCopied(true);
              } catch {
                window.prompt('Copy your referral link', link.href);
              }
            }}
            className="min-h-[38px] px-3.5 text-xs font-bold rounded-xl border border-slate-700 bg-slate-800/90 text-white hover:bg-slate-700 flex items-center justify-center gap-1.5 shrink-0"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy link'}</span>
          </Button>
        </div>
      </details>
    </section>
  );
}
