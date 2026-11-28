import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useChat, useRoomContext } from '@livekit/components-react';
import { MessageCircle, X } from 'lucide-react';

export default function ConferenceChatAlert() {
  const room = useRoomContext();
  const { chatMessages } = useChat();
  const seen = useRef(new Set<string>());
  const [alert, setAlert] = useState<{ id: string; sender: string } | null>(null);

  useEffect(() => {
    let latest: typeof alert = null;
    for (const message of chatMessages) {
      if (!message.from || message.from.identity === room.localParticipant.identity || seen.current.has(message.id)) continue;
      seen.current.add(message.id);
      latest = { id: message.id, sender: message.from.name?.trim() || 'A participant' };
    }
    if (latest) setAlert(latest);
  }, [chatMessages, room]);

  useEffect(() => {
    if (!alert) return;
    const timer = window.setTimeout(() => setAlert(null), 10000);
    return () => window.clearTimeout(timer);
  }, [alert]);

  return createPortal(
    <div className="pointer-events-none fixed inset-x-3 bottom-[max(7rem,env(safe-area-inset-bottom))] z-[90] flex justify-end">
      <div role="status" aria-live="polite" aria-atomic="true">
        {alert && (
          <div className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-[#4a7797] bg-[#101f30] p-3 text-sm text-[#eef5ff] shadow-xl">
            <MessageCircle className="mt-1 size-5 shrink-0 text-[#a6ddff]" aria-hidden="true" />
            <div className="min-w-0 flex-1 break-words">
              <strong>New chat message</strong>
              <p className="m-0 mt-1 text-[#c5d6e9]">{alert.sender} sent a message. Select Chat in the call toolbar to read it.</p>
            </div>
            <button
              type="button"
              aria-label="Dismiss chat notification"
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-[#20364d] focus-visible:outline-2 focus-visible:outline-[#67cfff]"
              onClick={() => setAlert(null)}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
