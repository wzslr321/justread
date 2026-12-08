import type { Reading } from "../src/contract.ts";

/** Every word the card shows, in one place. */
export const copy = {
  focus: "Fokus",
  timeLimit: "Limit czasu",
  upTo: (minutes: number) => `do ${minutes} min`,
  seconds: "sek",
  minutes: "min",
  hours: "godz.",
  open: "Otwórz oryginał",
  discuss: "Omów w czacie",
  sources: "Źródła",
  more: "Pokaż kolejne",
  end: (minutes: number | null) =>
    minutes ? `To wszystko do ${minutes} min w tym fokusie.` : "To wszystko w tym fokusie.",
  nothingFits: "Nic nie mieści się w tym limicie. Zdejmij limit czasu albo zmień fokus.",
  nothingYet: "W tym fokusie nie ma jeszcze lektur.",
  failed: "Nie udało się pobrać lektur.",
  retry: "Spróbuj ponownie",
  ask: (reading: Reading) =>
    reading.title
      ? `Opowiedz mi, co jest najważniejsze w „${reading.title}” (${reading.url}).`
      : `Opowiedz mi więcej o tym wpisie: ${reading.source}, ${reading.url}.`,
};
