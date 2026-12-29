// eslint-disable-next-line no-restricted-imports -- the logic of ds/phone-number-input, kept here so `node --test` can run it
import { AsYouType, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/min";

/** A phone field: the value it saves, the text it shows, and the country once the number or the person says which. */
export type Phone = { value: string; text: string; country?: CountryCode };

/** The number as its country writes it, without punctuation at the end: Backspace would delete that instead of a digit. */
function spaced(typed: string, country: CountryCode): string {
  let text = new AsYouType(country).input(typed);
  if (/^\d+$/.test(text)) {
    // Without its trunk "0" the library leaves a national number unspaced; the international form does space it.
    const code = `+${getCountryCallingCode(country)}`;
    text = new AsYouType().input(code + text).slice(code.length).trim();
  }
  return text.replace(/(\d)\D+$/, "$1");
}

/** A saved value, for showing. Only "+16145550123" is split into country and number; an older free text stays as it is. */
export function openPhone(value: string): Phone {
  const number = value.startsWith("+") ? parsePhoneNumberFromString(value) : undefined;
  const ours = number?.country && number.isPossible() && number.number === value;
  return { value, text: ours ? spaced(number.nationalNumber, number.country!) : value, country: number?.country };
}

/** What someone typed or pasted. "+977 984…" moves to its own country; a number that can't exist (yet) is saved as typed. */
export function typePhone(typed: string, country: CountryCode): Phone {
  const number = parsePhoneNumberFromString(typed, country);
  const complete = number?.isPossible() ? number : undefined;
  const its = number?.country ?? country;
  const abroad = typed.trim().startsWith("+");
  const text = !abroad ? spaced(typed, its) : complete?.country ? spaced(complete.nationalNumber, complete.country) : new AsYouType().input(typed);
  return { value: complete?.number ?? text, text, country: its };
}

/** Another country. A complete number belonged to the old one, so it goes; anything else is read again in the new one. */
export function movePhone({ value, text }: Phone, country: CountryCode): Phone {
  return value.startsWith("+") ? { value: "", text: "", country } : typePhone(text, country);
}

/** Where the cursor goes after the text was spaced again: `digits` is how many digits stood behind it. */
export function caretAt(text: string, digits: number): number {
  let at = text.length;
  for (let left = digits; left > 0 && at > 0; ) if (/\d/.test(text[--at])) left--;
  while (digits > 0 && at > 0 && !/\d/.test(text[at - 1])) at--;
  return at;
}
