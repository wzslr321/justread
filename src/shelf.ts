import { z } from "zod";
import { id, type Reading } from "./contract.ts";
import { openLibrary, type Library } from "./library.ts";

/** Somewhere to keep JSON between requests, such as Workers KV. */
export type Storage = {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
};

/** Two pages count as one when only the fragment or a trailing slash differs. */
function address(link: string) {
  const url = new URL(link);
  return url.host + url.pathname.replace(/\/$/, "") + url.search;
}

/**
 * A reader's own shelf on top of the library the server ships with:
 * the readings an agent has added, what the reader has seen, and a profile if they saved one.
 * An agent writes "readings" and the card writes "seen", so neither overwrites the other.
 */
export function openShelf(storage: Storage, starter: { profile: unknown; readings: unknown[] }) {
  const list = async (key: string) => ((await storage.get(key)) ?? []) as unknown[];

  async function library(): Promise<Library> {
    const [profile, added, seen] = await Promise.all([storage.get("profile"), list("readings"), list("seen")]);
    const { profile: own, readings } = openLibrary(profile ?? starter.profile, [...added, ...starter.readings]);
    return { profile: { ...own, read: [...own.read, ...z.array(id).parse(seen)] }, readings, unchosen: profile == null };
  }

  return {
    library,

    /** Adds what is new and says why the rest was left out. */
    async add(candidates: Reading[]) {
      const { profile, readings } = await library();
      const shown = new Set(profile.focuses.flatMap((focus) => focus.topics ?? [focus.id]));
      const known = new Set(readings.flatMap((reading) => [reading.id, address(reading.url)]));
      const now = new Date().toISOString();
      const added: Reading[] = [];
      const skipped: { id: string; reason: string }[] = [];

      for (const candidate of candidates) {
        const reason =
          known.has(candidate.id) || known.has(address(candidate.url))
            ? "already in the catalogue"
            : candidate.topics.some((topic) => shown.has(topic))
              ? null
              : "no focus shows its topics";
        if (reason) {
          skipped.push({ id: candidate.id, reason });
          continue;
        }
        known.add(candidate.id).add(address(candidate.url));
        added.push({ ...candidate, added: now });
      }

      if (added.length) await storage.put("readings", [...added, ...(await list("readings"))]);
      return { added, skipped };
    },

    /** Replaces what the reader wants to read about. */
    async setFocuses(wanted: unknown) {
      const { profile } = openLibrary(wanted, []);
      await storage.put("profile", profile);
      return profile.focuses;
    },

    async markSeen(ids: string[]) {
      const seen = await list("seen");
      const all = [...new Set([...seen, ...ids])];
      if (all.length > seen.length) await storage.put("seen", all);
    },
  };
}

export type Shelf = Omit<ReturnType<typeof openShelf>, "library">;
