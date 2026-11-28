import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ClipboardList, Settings2 } from 'lucide-react';
import { Button, Notice, cn } from './ui';
import { WORKFLOW_CHANGED, announceWorkflowChange, dueLabel, workflowApi, type WorkflowTask } from './workflowApi';

const SHOWN = 6;

export default function TasksStrip({ onOpenLead, onOpenPricing, sample = false }: { onOpenLead: (leadId: string) => void; onOpenPricing: () => void; sample?: boolean }) {
  const [tasks, setTasks] = useState<WorkflowTask[] | null>(null);
  const [rateReady, setRateReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const load = useCallback(() => {
    workflowApi.tasks()
      .then((result) => { setTasks(result.tasks); setRateReady(result.rateReady); setError(null); })
      .catch((reason: Error & { status?: number }) => setError(reason.status === 503 ? null : reason.message));
  }, []);

  useEffect(() => {
    if (sample) return;
    load();
    const onChange = () => load();
    window.addEventListener(WORKFLOW_CHANGED, onChange);
    const timer = window.setInterval(load, 120_000);
    return () => { window.removeEventListener(WORKFLOW_CHANGED, onChange); window.clearInterval(timer); };
  }, [load, sample]);

  const finish = async (task: WorkflowTask) => {
    setBusy(task.id);
    try {
      await workflowApi.task(task.id, true);
      announceWorkflowChange(task.lead_id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update that task.');
    } finally {
      setBusy(null);
    }
  };

  if (sample) return null;
  if (tasks === null && !error) return null;
  const list = tasks || [];
  const shown = all ? list : list.slice(0, SHOWN);

  return (
    <div className="mt-4 grid gap-3">
      {!rateReady && (
        <Notice tone="warn" title="Set your Sunrun rate to start building proposals">
          <span className="block">Savings and proposals wait for the plan rate and its yearly increase.</span>
          <Button type="button" variant="ghost" className="mt-2 min-h-[38px] px-3 text-[0.84rem]" onClick={onOpenPricing}>
            <Settings2 className="h-3.5 w-3.5" /> Set pricing
          </Button>
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <details className="group rounded-2xl border border-slate-700/60 bg-slate-900/65 p-3.5 backdrop-blur-md shadow-md transition-all hover:border-slate-600/70">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-hub-ink">
          <span className="inline-flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <span className="text-white font-bold">Tasks</span>
            <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-xs font-bold text-amber-300 shadow-[0_0_10px_rgba(245,158,11,0.25)]">
              {list.length}
            </span>
          </span>
          <div className="flex items-center gap-2.5">
            {list.length > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                <span>Next:</span>
                <span className="text-slate-200">{list[0].leadName ? `${list[0].leadName} · ${list[0].title}` : list[0].title}</span>
              </span>
            )}
            <ChevronDown className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
          </div>
        </summary>
        {list.length > SHOWN && (
          <button type="button" className="mt-2 text-[0.82rem] font-semibold text-cyan-400 hover:underline" onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${list.length}`}
          </button>
        )}
        {list.length === 0 ? (
          <p className="m-0 mt-2 text-[0.88rem] text-slate-400">Nothing due. New tasks appear here as leads move through the sale.</p>
        ) : (
          <ul className="m-0 mt-2 grid list-none gap-1.5 p-0">
            {shown.map((task) => {
              const due = dueLabel(task.due_at);
              return (
                <li key={task.id} className="flex items-start gap-2.5 rounded-xl px-2 py-2 hover:bg-slate-800/50 transition-colors">
                  <button
                    type="button"
                    aria-label={`Mark done: ${task.title}`}
                    disabled={busy === task.id}
                    onClick={() => void finish(task)}
                    className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-600 text-slate-400 hover:border-emerald-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                  </button>
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpenLead(task.lead_id)}>
                    <span className="block text-[0.9rem] font-semibold leading-snug text-white">{task.title}</span>
                    <span className="block text-[0.78rem] text-slate-400">
                      {task.leadName}
                      {due.text && <span className={cn('ml-1.5 font-semibold', due.overdue ? 'text-rose-400' : 'text-slate-400')}>· {due.text}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </details>
    </div>
  );
}
