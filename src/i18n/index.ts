import { en, type MessageKey } from './en';
import { ru } from './ru';
import type { Locale } from '@core/types';

const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, ru };

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export function makeT(locale: Locale): Translate {
  const dict = dictionaries[locale] ?? en;
  return (key, params) => {
    let text: string = dict[key] ?? en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

export type { MessageKey };
