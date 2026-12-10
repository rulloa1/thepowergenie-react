import { useEffect, useId, useState } from 'react';
import { Download, Zap } from 'lucide-react';
import type { UsageMonth } from '../../../shared/types';
import { METER_CONSENT_TEXT, validateEsiId } from '../../lib/esiId';
import { monthLabel, monthlyCsv, summarizeMonthly, usageStatusCopy, type MonthlyRow } from '../../lib/usage';
import { Button, Notice, Spinner, cn, inputClass } from '../../hub/ui';
import { smtApi, type SmtLookupResult } from '../../hub/smtApi';
import { announceWorkflowChange } from '../../hub/workflowApi';

function toMonthlyRows(history: UsageMonth[] | null | undefined): MonthlyRow[] {
  if (!Array.isArray(history)) return [];
  const rows: MonthlyRow[] = [];
  for (const point of history) {
    if (!point || typeof point.month !== 'string' || typeof point.kwh !== 'number' || !Number.isFinite(point.kwh)) continue;
    const match = /^(\d{4})-(\d{2})$/.exec(point.month.trim());
    if (!match) continue;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) continue;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    rows.push({
      periodStart: `${match[1]}-${match[2]}-01`,
      periodEnd: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`,
      kwh: Math.round(point.kwh * 10) / 10,
    });
  }
  return summarizeMonthly(rows).rows;
}

function downloadCsv(rows: MonthlyRow[], esiId: string) {
  const blob = new Blob([monthlyCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = esiId ? `usage-${esiId.slice(-6)}.csv` : 'usage-12mo.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function EsiIdUsageLookup({
  customerId,
  initialEsiId = '',
  initialMeterNumber = '',
  initialEmail = '',
  initialUsageHistory = null,
  demo = false,
  compact = false,
  onUsageLoaded,
}: {
  customerId?: string;
  initialEsiId?: string | null;
  initialMeterNumber?: string | null;
  initialEmail?: string | null;
  initialUsageHistory?: UsageMonth[] | null;
  demo?: boolean;
  compact?: boolean;
  onUsageLoaded?: (payload: {
    esiId: string;
    meterNumber: string | null;
    usageHistory: UsageMonth[];
    monthly: MonthlyRow[];
  }) => void;
}) {
  const esiInputId = useId();
  const meterInputId = useId();
  const emailInputId = useId();
  const consentInputId = useId();

  const [esiId, setEsiId] = useState(initialEsiId || '');
  const [meterNumber, setMeterNumber] = useState(initialMeterNumber || '');
  const [email, setEmail] = useState(initialEmail || '');
  const [consent, setConsent] = useState(false);

  const [result, setResult] = useState<SmtLookupResult | null>(() => {
    const initialRows = toMonthlyRows(initialUsageHistory);
    if (!initialRows.length && !initialEsiId) return null;
    const summary = summarizeMonthly(initialRows);
    return {
      esiId: initialEsiId || null,
      meterNumber: initialMeterNumber || null,
      email: initialEmail || null,
      authorization: null,
      monthly: summary.rows,
      usageHistory: initialUsageHistory || [],
      summary,
      totalKwh: summary.rows.length ? Math.round(summary.rows.reduce((sum, row) => sum + row.kwh, 0)) : null,
      source: summary.rows.length ? 'bill_history' : 'none',
      smtConfigured: false,
      asyncDelivery: false,
      message: null,
    };
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    if (initialEsiId && !esiId) setEsiId(initialEsiId);
  }, [initialEsiId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialMeterNumber && !meterNumber) setMeterNumber(initialMeterNumber);
  }, [initialMeterNumber]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialEmail && !email) setEmail(initialEmail);
  }, [initialEmail]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (demo || !customerId || customerId.startsWith('demo-')) return;
    let alive = true;
    smtApi
      .get({ customerId })
      .then((data) => {
        if (!alive) return;
        setResult(data);
        if (data.esiId) setEsiId((prev) => prev || data.esiId || '');
        if (data.meterNumber) setMeterNumber((prev) => prev || data.meterNumber || '');
        if (data.email) setEmail((prev) => prev || data.email || '');
      })
      .catch(() => {
        // Keep manual ESID entry available even if initial fetch fails.
      });
    return () => {
      alive = false;
    };
  }, [customerId, demo]);

  const handleLookup = async () => {
    const valid = validateEsiId(esiId);
    if (!valid) {
      setError('Enter the ESI ID from the bill (17 to 22 digits).');
      return;
    }
    setError(null);
    setStatusNote(null);

    if (demo || (customerId && customerId.startsWith('demo-'))) {
      const existing = toMonthlyRows(initialUsageHistory);
      const summary = summarizeMonthly(existing);
      const demoTotal = summary.rows.length ? Math.round(summary.rows.reduce((sum, row) => sum + row.kwh, 0)) : null;
      setResult({
        esiId: valid,
        meterNumber: meterNumber.trim() || null,
        email: email.trim() || null,
        authorization: { status: existing.length ? 'approved' : 'pending_setup', agreementNumber: null, syncNote: null, lastCheckedAt: null },
        monthly: summary.rows,
        usageHistory: initialUsageHistory || [],
        summary,
        totalKwh: demoTotal,
        source: summary.rows.length ? 'smt' : 'none',
        smtConfigured: false,
        asyncDelivery: false,
        message: existing.length
          ? `Sample mode: loaded ${summary.rows.length} months for ESI ID ${valid}.`
          : `Sample mode: validated ESI ID ${valid}. Sign in with live Smart Meter Texas credentials to pull 12-month usage.`,
      });
      setStatusNote(
        existing.length
          ? `Sample mode: loaded ${summary.rows.length} months for ESI ID ${valid}.`
          : `Sample mode: validated ESI ID ${valid}. Sign in with live Smart Meter Texas credentials to pull 12-month usage.`,
      );
      if (existing.length && onUsageLoaded) {
        onUsageLoaded({
          esiId: valid,
          meterNumber: meterNumber.trim() || null,
          usageHistory: initialUsageHistory || [],
          monthly: summary.rows,
        });
      }
      return;
    }

    setLoading(true);
    try {
      const data = await smtApi.lookup({
        esiId: valid,
        customerId: customerId || undefined,
        meterNumber: meterNumber.trim() || undefined,
        email: email.trim() || undefined,
        consent,
      });
      setResult(data);
      if (data.esiId) setEsiId(data.esiId);
      if (data.meterNumber) setMeterNumber(data.meterNumber);
      if (data.email) setEmail(data.email);
      if (data.message) setStatusNote(data.message);
      if (customerId) announceWorkflowChange(customerId);
      if (onUsageLoaded) {
        onUsageLoaded({
          esiId: data.esiId || valid,
          meterNumber: data.meterNumber,
          usageHistory: data.usageHistory,
          monthly: data.monthly,
        });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Smart Meter Texas lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const rows = result?.monthly ?? [];
  const peak = result?.summary.peak?.kwh ?? 0;

  return (
    <section
      aria-label="ESI ID 12-month usage lookup"
      className={cn(
        'rounded-xl border border-hub-line bg-hub-surface text-hub-ink',
        compact ? 'm-3 p-3.5' : 'p-4',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-hub-accent-ink" aria-hidden="true" />
          <h3 className="m-0 text-sm font-bold text-hub-ink">12-month usage · ESI ID</h3>
        </div>
        {result?.source === 'smt' && (
          <span className="rounded-full bg-hub-success px-2 py-0.5 text-[0.7rem] font-bold text-hub-success-ink">
            Smart Meter Texas
          </span>
        )}
      </div>
      <p className="m-0 mt-1 text-[0.8rem] leading-relaxed text-hub-soft">
        Enter the 17–22 digit ESI ID to pull the last 12 months of electric usage.
      </p>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={esiInputId} className="mb-1 block text-[0.74rem] font-semibold text-hub-soft">
            ESI ID
          </label>
          <input
            id={esiInputId}
            inputMode="numeric"
            autoComplete="off"
            placeholder="10089010238148892"
            value={esiId}
            onChange={(event) => setEsiId(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleLookup();
              }
            }}
            className={cn(inputClass, 'min-h-[40px] py-2 text-sm')}
          />
        </div>
        <Button
          type="button"
          variant="primary"
          disabled={loading}
          onClick={() => void handleLookup()}
          className="min-h-[40px] shrink-0 px-3.5 text-[0.84rem]"
        >
          {loading ? <Spinner className="h-4 w-4" /> : 'Get 12-month usage'}
        </Button>
      </div>

      <details className="mt-2.5 rounded-lg border border-hub-line/80 bg-hub-muted px-3 py-2 text-[0.8rem]">
        <summary className="cursor-pointer font-semibold text-hub-soft select-none">
          Need meter authorization? Send Smart Meter Texas approval
        </summary>
        <div className="mt-2.5 grid gap-2.5">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor={meterInputId} className="mb-1 block text-[0.72rem] font-semibold text-hub-soft">
                Meter number
              </label>
              <input
                id={meterInputId}
                autoComplete="off"
                placeholder="e.g. 144054330"
                value={meterNumber}
                onChange={(event) => setMeterNumber(event.target.value)}
                className={cn(inputClass, 'min-h-[38px] py-1.5 text-sm')}
              />
            </div>
            <div>
              <label htmlFor={emailInputId} className="mb-1 block text-[0.72rem] font-semibold text-hub-soft">
                Customer email
              </label>
              <input
                id={emailInputId}
                type="email"
                autoComplete="off"
                placeholder="customer@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={cn(inputClass, 'min-h-[38px] py-1.5 text-sm')}
              />
            </div>
          </div>
          <label htmlFor={consentInputId} className="flex items-start gap-2 text-[0.76rem] leading-snug text-hub-soft">
            <input
              id={consentInputId}
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>{METER_CONSENT_TEXT}</span>
          </label>
        </div>
      </details>

      {error && (
        <div className="mt-2.5">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      {statusNote && !error && (
        <p className="m-0 mt-2.5 text-[0.8rem] leading-snug text-hub-soft" role="status">
          {statusNote}
        </p>
      )}

      {result?.authorization && !statusNote && !error && (
        <p className="m-0 mt-2 text-[0.78rem] text-hub-soft">
          {usageStatusCopy(result.authorization.status)}
        </p>
      )}

      {rows.length > 0 && (
        <div className="mt-3 rounded-xl border border-hub-line bg-hub-muted p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="m-0 text-[0.72rem] font-semibold uppercase tracking-wide text-hub-soft">
                Last {rows.length} month{rows.length === 1 ? '' : 's'}
              </p>
              <p className="m-0 mt-0.5 text-base font-bold text-hub-ink">
                {result?.totalKwh?.toLocaleString('en-US')} kWh total
                {result?.summary.averageKwh != null ? ` · ${Math.round(result.summary.averageKwh).toLocaleString('en-US')} kWh/mo avg` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadCsv(rows, result?.esiId || esiId)}
              className="inline-flex items-center gap-1 rounded-lg border border-hub-line bg-hub-surface px-2.5 py-1 text-xs font-semibold text-hub-ink hover:border-hub-ink"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV
            </button>
          </div>

          <div
            className="mt-3 grid h-24 items-end gap-1"
            style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}
            aria-hidden="true"
          >
            {rows.map((row) => (
              <div
                key={row.periodStart}
                className="flex h-full min-w-0 flex-col justify-end"
                title={`${monthLabel(row.periodStart)}: ${Math.round(row.kwh)} kWh`}
              >
                <div
                  className="min-h-1 w-full rounded-t bg-hub-chart"
                  style={{ height: `${Math.max(8, Math.round((row.kwh / (peak || 1)) * 100))}%` }}
                />
              </div>
            ))}
          </div>

          <div className="mt-2.5 max-h-40 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-hub-soft">
                  <th className="py-1 pr-2 font-semibold">Month</th>
                  <th className="py-1 text-right font-semibold">kWh</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.periodStart} className="border-t border-hub-line/60">
                    <td className="py-1 pr-2">{monthLabel(row.periodStart)}</td>
                    <td className="py-1 text-right font-semibold">{Math.round(row.kwh).toLocaleString('en-US')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
