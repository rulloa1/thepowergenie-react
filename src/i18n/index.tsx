import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Globe } from 'lucide-react';
import { LANGS, STRINGS, type Lang, type Strings } from './strings';

export { fill } from './strings';
export type { Lang, Strings } from './strings';

const STORAGE_KEY = 'pg-lang';

/** `?lang=es` (shareable, e.g. on a Spanish flyer QR) → saved choice → browser language → English. */
export function initialLang(): Lang {
  const isLang = (value: string | null | undefined): value is Lang => !!value && (LANGS as string[]).includes(value);
  const fromUrl = new URLSearchParams(window.location.search).get('lang');
  if (isLang(fromUrl)) return fromUrl;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* storage blocked */
  }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag?.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return 'en';
}

type LangState = { lang: Lang; t: Strings; setLang: (lang: Lang) => void };

const LangContext = createContext<LangState>({ lang: 'en', t: STRINGS.en, setLang: () => {} });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang;
  }, [lang]);

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage blocked */
    }
  };

  return <LangContext.Provider value={{ lang, t: STRINGS[lang], setLang }}>{children}</LangContext.Provider>;
}

export function useLang(): LangState {
  return useContext(LangContext);
}

/** Compact language picker. Each option is labelled in its own language. */
export function LanguageSwitcher({ tone = 'light', className = '' }: { tone?: 'light' | 'dark'; className?: string }) {
  const { lang, setLang } = useLang();
  const dark = tone === 'dark';
  return (
    <label
      className={`relative inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-[0.85rem] font-semibold ${
        dark ? 'border-white/20 bg-white/10 text-white' : 'border-[#1A1A2E]/12 bg-white/80 text-[#1A1A2E]'
      } ${className}`}
    >
      <Globe className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
      <span className="sr-only">Language / Idioma</span>
      <select
        value={lang}
        onChange={(event) => setLang(event.target.value as Lang)}
        className="cursor-pointer appearance-none bg-transparent pr-1 font-semibold outline-none focus-visible:underline"
      >
        {LANGS.map((code) => (
          <option key={code} value={code} className="text-[#1A1A2E]">
            {STRINGS[code].langName}
          </option>
        ))}
      </select>
    </label>
  );
}
