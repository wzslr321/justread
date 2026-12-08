import type { Reading } from "../src/contract.ts";

/** Every word the card shows, in each language it speaks. */
const en = {
  focus: "Focus",
  timeLimit: "Time limit",
  upTo: (minutes: number) => `up to ${minutes} min`,
  seconds: "sec",
  minutes: "min",
  hours: "h",
  open: "Open original",
  discuss: "Discuss in chat",
  sources: "Sources",
  more: "Show more",
  end: (minutes: number | null) =>
    minutes ? `That is everything up to ${minutes} min in this focus.` : "That is everything in this focus.",
  nothingFits: "Nothing fits this limit. Remove the time limit or switch focus.",
  nothingYet: "This focus has no readings yet.",
  failed: "Could not load the readings.",
  retry: "Try again",
  ask: (reading: Reading) =>
    reading.title
      ? `Tell me what matters most in “${reading.title}” (${reading.url}).`
      : `Tell me more about this entry: ${reading.source}, ${reading.url}.`,
};
export type Copy = typeof en;

const pl: Copy = {
  focus: "Fokus",
  timeLimit: "Limit czasu",
  upTo: (minutes) => `do ${minutes} min`,
  seconds: "sek",
  minutes: "min",
  hours: "godz.",
  open: "Otwórz oryginał",
  discuss: "Omów w czacie",
  sources: "Źródła",
  more: "Pokaż kolejne",
  end: (minutes) => (minutes ? `To wszystko do ${minutes} min w tym fokusie.` : "To wszystko w tym fokusie."),
  nothingFits: "Nic nie mieści się w tym limicie. Zdejmij limit czasu albo zmień fokus.",
  nothingYet: "W tym fokusie nie ma jeszcze lektur.",
  failed: "Nie udało się pobrać lektur.",
  retry: "Spróbuj ponownie",
  ask: (reading) =>
    reading.title
      ? `Opowiedz mi, co jest najważniejsze w „${reading.title}” (${reading.url}).`
      : `Opowiedz mi więcej o tym wpisie: ${reading.source}, ${reading.url}.`,
};

/** English, unless the reader's language is one of the others the card speaks. */
export const copyFor = (locale?: string): Copy => (locale?.toLowerCase().startsWith("pl") ? pl : en);
