export type Lang = 'ar' | 'en';
export const tr = (lang: Lang) => (ar: string, en: string) => (lang === 'ar' ? ar : en);
