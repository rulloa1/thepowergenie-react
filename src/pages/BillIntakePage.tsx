import React, { useEffect, useRef, useState } from 'react';
import { Check, FileUp, Lock, Phone, X } from 'lucide-react';
import { BrandMark, Notice, Spinner, cn, inputClass, labelClass } from '../hub/ui';
import { LanguageSwitcher, fill, useLang } from '../i18n';

const MAX_BILL = 10 * 1024 * 1024;
const BILL_ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif';
const BILL_EXT = /\.(pdf|jpe?g|png|webp|heic|heif)$/i;
const BILL_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function mimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'image/jpeg';
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(payload.error || '');
  return payload as T;
}

export default function BillIntakePage() {
  const { t } = useLang();
  const b = t.bill;
  const [esiid, setEsiid] = useState(() => {
    // Horace can text a per-customer link: /bill?esiid=100890123456789012
    const fromLink = new URLSearchParams(window.location.search).get('esiid') ?? '';
    return fromLink.replace(/\D/g, '').slice(0, 22);
  });
  const [accountNumber, setAccountNumber] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const honeypot = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = b.docTitle;
  }, [b.docTitle]);

  const pickFile = (next: File | null) => {
    setFileError(null);
    setError(null);
    if (!next) return setFile(null);
    if (!BILL_EXT.test(next.name) && !BILL_TYPES.has(next.type.toLowerCase())) {
      setFile(null);
      return setFileError(b.errType);
    }
    if (next.size > MAX_BILL) {
      setFile(null);
      return setFileError(b.errSize);
    }
    setFile(next);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const id = esiid.replace(/[\s-]/g, '');
    if (!/^\d{17,22}$/.test(id)) {
      setError(b.errEsiid);
      return;
    }
    if (accountNumber.trim().length < 3) {
      setError(b.errAccount);
      return;
    }
    if (!file) {
      setError(b.errFile);
      return;
    }
    setBusy(true);
    try {
      const started = await postJson<{ signedUrl: string; receipt: string }>('/api/assistant?route=uploads', {
        fileName: file.name,
        mimeType: file.type || mimeFromName(file.name),
        sizeBytes: file.size,
        pg_leave_blank: honeypot.current?.value ?? '',
      });
      const body = new FormData();
      body.append('cacheControl', '3600');
      body.append('', file, file.name);
      const uploaded = await fetch(started.signedUrl, { method: 'PUT', body });
      if (!uploaded.ok) throw new Error(b.errUpload);
      await postJson('/api/assistant?route=bill-intake', {
        esiid: id,
        accountNumber: accountNumber.trim(),
        receipt: started.receipt,
        pg_leave_blank: honeypot.current?.value ?? '',
      });
      setSent(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : b.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="book-page min-h-screen bg-gradient-to-b from-[#F8FAFC] via-[#F8FAFC] to-[#F1F5F9] text-[#1A1A2E]">
      <header className="border-b border-[#E2E8F0] bg-white/90">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <BrandMark />
          <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <a
            href="tel:+15102417007"
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1.5 text-[0.88rem] font-bold text-[#1A1A2E] no-underline transition-all hover:border-[#FF6B00] hover:bg-white"
          >
            <Phone className="h-4 w-4 text-[#FF6B00]" />
            <span className="hidden sm:inline">510-241-7007</span>
            <span className="sm:hidden">{b.call}</span>
          </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        {sent ? (
          <section className="rounded-3xl border border-[#E2E8F0] bg-white p-7 text-center shadow-[0_12px_40px_rgba(10,20,40,0.06)] sm:p-10">
            <span className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#DCFCE7]">
              <Check className="h-8 w-8 text-[#166534]" strokeWidth={2.5} />
            </span>
            <h1 className="m-0 text-2xl font-extrabold tracking-tight">{b.doneTitle}</h1>
            <p className="mt-4 text-[0.98rem] leading-relaxed text-[#4A5568]">
              {fill(b.doneBody, { last4: esiid.replace(/\D/g, '').slice(-4) })}
            </p>
            <p className="mt-3 text-[0.98rem] leading-relaxed text-[#4A5568]">
              {b.doneHelp}{' '}
              <a className="font-bold text-[#0066CC] underline" href="tel:+15102417007">
                510-241-7007
              </a>
              .
            </p>
          </section>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFE0CC] bg-[#FFF5EC] px-3 py-1 text-[0.72rem] font-bold uppercase tracking-wider text-[#FF6B00]">
              {b.badge}
            </span>
            <h1 className="m-0 mt-3 text-[clamp(1.8rem,4vw,2.5rem)] font-extrabold leading-tight tracking-tight">
              {b.title}
            </h1>
            <p className="mt-3 text-[1rem] leading-relaxed text-[#4A5568]">
              {b.lead}
            </p>

            <form
              onSubmit={submit}
              className="mt-7 grid gap-5 rounded-3xl border border-[#E2E8F0] bg-white p-5 shadow-[0_8px_30px_rgba(10,20,40,0.04)] sm:p-7"
            >
              <div aria-hidden="true" className="sr-only">
                <label>
                  Leave this blank
                  <input ref={honeypot} name="pg_leave_blank" tabIndex={-1} autoComplete="off" defaultValue="" />
                </label>
              </div>

              <div>
                <label htmlFor="bill-esiid" className={labelClass}>
                  {b.esiid}
                </label>
                <input
                  id="bill-esiid"
                  name="esiid"
                  className={inputClass}
                  inputMode="numeric"
                  autoComplete="off"
                  value={esiid}
                  onChange={(event) => setEsiid(event.target.value)}
                  placeholder={b.esiidPlaceholder}
                  required
                />
                <p className="mt-1.5 text-[0.8rem] leading-relaxed text-[#64748B]">
                  {b.esiidHelp}
                </p>
              </div>

              <div>
                <label htmlFor="bill-account" className={labelClass}>
                  {b.account}
                </label>
                <input
                  id="bill-account"
                  name="accountNumber"
                  className={inputClass}
                  autoComplete="off"
                  value={accountNumber}
                  onChange={(event) => setAccountNumber(event.target.value)}
                  placeholder={b.accountPlaceholder}
                  maxLength={40}
                  required
                />
              </div>

              <div>
                <span className={labelClass} id="bill-file-label">
                  {b.file}
                </span>
                {file ? (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#86EFAC] bg-[#F0FDF4] px-4 py-3">
                    <span className="flex min-w-0 items-center gap-2.5 text-[0.92rem]">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#166534]">
                        <Check className="h-4 w-4" strokeWidth={2.5} />
                      </span>
                      <span className="truncate">
                        <span className="font-bold text-[#14532D]">{file.name}</span>{' '}
                        <span className="text-[0.8rem] text-[#166534]">({formatBytes(file.size)})</span>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => pickFile(null)}
                      className="shrink-0 rounded-lg p-1.5 text-[#166534] transition hover:bg-[#DCFCE7]"
                      aria-label={b.fileRemove}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#FAFBFD] px-4 py-6 text-center transition-all hover:border-[#FF6B00] hover:bg-[#FFFBF7]">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF5EC] text-[#FF6B00]">
                      <FileUp className="h-5 w-5" />
                    </span>
                    <span className="text-[0.95rem] font-bold">{b.fileAdd}</span>
                    <span className="text-[0.78rem] text-[#64748B]">{b.fileTypes}</span>
                    <input
                      type="file"
                      accept={BILL_ACCEPT}
                      aria-labelledby="bill-file-label"
                      className="sr-only"
                      onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                )}
                {fileError && <p className="mt-2 text-[0.86rem] font-bold text-[#B42318]">{fileError}</p>}
                <p className="mt-2 flex items-center gap-1.5 text-[0.78rem] text-[#64748B]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  {b.private}
                </p>
              </div>

              {error && <Notice tone="error">{error}</Notice>}

              <button
                type="submit"
                disabled={busy}
                className={cn(
                  'inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#C24E00] px-5 text-[1rem] font-bold text-white shadow-md transition-all',
                  'hover:bg-[#B34700] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2',
                  'disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B] disabled:shadow-none',
                )}
              >
                {busy ? (
                  <>
                    <Spinner className="h-5 w-5" /> {b.sending}
                  </>
                ) : (
                  b.send
                )}
              </button>
            </form>
          </>
        )}
      </main>

      <footer className="mx-auto max-w-2xl px-4 pb-10 text-[0.78rem] text-[#64748B] sm:px-6">
        <p className="m-0">
          The Power Genie · Houston, TX ·{' '}
          <a className="text-[#0066CC] underline" href="/privacy">
            Privacy Policy
          </a>{' '}
          ·{' '}
          <a className="text-[#0066CC] underline" href="/terms">
            Terms
          </a>
        </p>
      </footer>
    </div>
  );
}
