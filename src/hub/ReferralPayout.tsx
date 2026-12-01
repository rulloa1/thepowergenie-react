import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Button } from './ui';

const methods = ['Cash App', 'Zelle', 'Other'];

export default function ReferralPayout({ referralKey, state }: { referralKey: string; state: string }) {
  const [method, setMethod] = useState('');
  const [destination, setDestination] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'load-error' | 'save-error'>('loading');

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.from('hub_referral_payout_preferences')
      .select('method,destination')
      .eq('referral_key', referralKey)
      .eq('referral_state', state)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        setMethod(data?.method ?? '');
        setDestination(data?.destination ?? '');
        setStatus(error ? 'load-error' : 'ready');
      });
    return () => { active = false; };
  }, [referralKey, state]);

  async function save() {
    if (!supabase || !methods.includes(method) || !destination.trim()) return;
    setStatus('saving');
    const { error } = await supabase.from('hub_referral_payout_preferences').upsert({
      referral_key: referralKey,
      referral_state: state,
      method,
      destination: destination.trim(),
    }, { onConflict: 'referral_key,referral_state' });
    setStatus(error ? 'save-error' : 'saved');
  }

  return (
    <fieldset disabled={status === 'loading' || status === 'saving' || status === 'load-error'} className="mt-3 grid gap-2 rounded-xl border border-slate-700 p-3 text-xs text-slate-300">
      <legend className="px-1 font-semibold">Private payout details</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">
          Payment method
          <select value={method} onChange={event => { setMethod(event.target.value); setStatus('ready'); }} className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5">
            <option value="">Select a method</option>
            {methods.map(option => <option key={option}>{option}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          Payment handle or instructions
          <input value={destination} maxLength={160} onChange={event => { setDestination(event.target.value); setStatus('ready'); }} placeholder="$cashtag, Zelle email or phone" className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" type="button" disabled={!method || !destination.trim() || status === 'saved'} onClick={save}>Save payout details</Button>
        <span role="status">{{
          loading: 'Loading…',
          ready: '',
          saving: 'Saving…',
          saved: 'Saved',
          'load-error': 'Payout details could not be loaded. Refresh to retry.',
          'save-error': 'Could not save. Try again.',
        }[status]}</span>
      </div>
    </fieldset>
  );
}
