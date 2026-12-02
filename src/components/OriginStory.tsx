/**
 * "The birth of the PowerGenie" — Horace's own account, told in first person.
 * Sits between the scroll flight and the quote panel on the homepage.
 */
import { useLang } from '../i18n';

export default function OriginStory() {
  const { t } = useLang();
  const o = t.origin;
  return (
    <section
      id="origin"
      aria-labelledby="origin-title"
      className="relative z-45 overflow-hidden bg-[#0B1424] px-[clamp(16px,5vw,64px)] py-[clamp(64px,9vw,120px)] text-[#F4F6FB]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 right-[-10%] h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(255,107,0,0.22),transparent_65%)]"
      />
      <div className="relative mx-auto grid max-w-[1180px] gap-[clamp(28px,5vw,72px)] md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <header>
          <p className="m-0 text-[0.75rem] font-bold uppercase tracking-[0.16em] text-[#FF8A2B]">{o.eyebrow}</p>
          <h2
            id="origin-title"
            className="m-0 mt-3 text-[clamp(2.1rem,5vw,3.6rem)] font-extrabold leading-[1.02] tracking-tight"
          >
            {o.titleA}<span className="text-[#FF8A2B]">{o.titleB}</span>{o.titleC}
          </h2>
          <p className="m-0 mt-5 max-w-[34ch] text-[1.05rem] leading-relaxed text-[#A9B3C7]">
            {o.lead}
          </p>
          <dl className="m-0 mt-8 grid max-w-[420px] grid-cols-3 gap-3">
            {o.stats.map(([value, label]) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                <dt className="sr-only">{label}</dt>
                <dd className="m-0 text-[1.35rem] font-extrabold text-white">{value}</dd>
                <dd className="m-0 mt-0.5 text-[0.75rem] leading-snug text-[#A9B3C7]">{label}</dd>
              </div>
            ))}
          </dl>
        </header>

        <div className="space-y-5 text-[1.02rem] leading-[1.75] text-[#D9E1EE]">
          <p className="m-0">
            {o.p1}
          </p>
          <p className="m-0">
            {o.p2}
          </p>
          <p className="m-0">
            {o.p3}
          </p>
          <blockquote className="m-0 border-l-4 border-[#FF6B00] pl-5 text-[1.35rem] font-extrabold leading-snug tracking-tight text-white">
            {o.boom}
          </blockquote>
          <p className="m-0 text-[0.95rem] font-semibold text-[#FF8A2B]">{o.sign}</p>
        </div>
      </div>
    </section>
  );
}
