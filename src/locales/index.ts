import { createContext, useContext } from 'react';
import { vi, type TranslationKeys } from './vi';
import { en } from './en';

export type Language = 'vi' | 'en';

export const dictionaries: Record<Language, TranslationKeys> = { vi, en };

export interface LanguageContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: TranslationKeys;
}

export const LanguageContext = createContext<LanguageContextValue>({
  lang: 'vi',
  setLang: () => {},
  t: vi,
});

export function useTranslation() {
  return useContext(LanguageContext);
}
