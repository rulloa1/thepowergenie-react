import { useState } from 'react';
import { conferenceApi } from './conferenceApi';
import { Button } from './ui';
import { dueLabel } from './workflowApi';

export default function ConferenceGuide({ customerId }: { customerId: string }) {
  const [reply, setReply] = useState<Awaited<ReturnType<typeof conferenceApi.guidance>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async (topic: 'next' | 'wrap') => {
    if (busy) return;
    setReply(null);
    setError(null);
    setBusy(true);
    try {
      setReply(await conferenceApi.guidance(customerId, topic));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The guide is unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pg-proposal-card" aria-label="AI guide for staff">
      <h3>AI guide</h3>
      <p>Review this customer’s open tasks alongside a general consultation checklist.</p>
      <div className="pg-proposal-actions">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void ask('next')}>
          What’s next?
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => void ask('wrap')}>
          Before we wrap up
        </Button>
      </div>
      <div className="mt-3" role="status" aria-live="polite">
        {busy && <p>Checking open tasks and proposal status…</p>}
        {error && <p className="text-hub-danger">{error}</p>}
        {reply && (
          <div className="grid gap-3">
            <div className="rounded-lg border border-hub-line p-3">
              <h4 className="m-0 text-sm font-semibold">Customer tasks</h4>
              <p>Proposal status {reply.proposalStatus ?? 'unavailable'}</p>
              {reply.tasks.length ? (
                <ol className="my-2 list-decimal space-y-2 pl-5 text-sm">
                  {reply.tasks.map((task, index) => (
                    <li key={index}>{task.title} <span className="text-hub-soft">{task.due_at ? dueLabel(task.due_at).text : ''}</span></li>
                  ))}
                </ol>
              ) : <p>No open tasks.</p>}
            </div>
            <div className="rounded-lg border border-hub-line p-3">
              <h4 className="m-0 text-sm font-semibold">{reply.fallback ? 'Consultation checklist' : 'AI consultation checklist'}</h4>
              <p className="whitespace-pre-wrap break-words">{reply.text}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
