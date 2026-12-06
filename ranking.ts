import type { CatalogEntry, Focus } from "./selection.ts";

// These words describe a reading request rather than the subject of a reading.
const stopWords = new Set(
  (
    "a an and are as at be by can do does for from how i in into is it me my of on or our read " +
    "reading some something that the their there this to was what when which with would about want " +
    "please explain useful article agent agents eval evals model models learn interested " +
    "albo ale artykul artykulow bez bo chcialbym chce co cos czy czym dla dlaczego do gdy gdzie " +
    "i interesuje jak jaka jakie jakis jest jestem kiedy ktory ktore mam material mi mnie moze na nad " +
    "nie o od oraz po pod prosze przez przy sa sie tak ten to tym w we z za ze tekst poczytac " +
    "agenta agentow agentami agentach modelu modeli"
  ).split(/\s+/),
);

function terms(text: string) {
  const normalized = text.toLowerCase().replaceAll("ł", "l").normalize("NFKD").replace(/\p{M}/gu, "");
  const words = normalized.match(/[\p{L}\d]+/gu) ?? [];
  return new Set(words.filter((word) => word.length > 1 && !stopWords.has(word)));
}

// Exact terms have full weight. A shared, long prefix is weaker evidence and
// accommodates inflections in Polish and English without a topic dictionary.
function tokenWeight(query: string, document: Set<string>) {
  if (document.has(query)) return 1;
  if (query.length < 5) return 0;
  for (const word of document) {
    const shorter = Math.min(query.length, word.length);
    if (shorter >= 5 && query.slice(0, shorter - 1) === word.slice(0, shorter - 1)) return 0.65;
  }
  return 0;
}

function splitIntent(text: string) {
  const avoided: string[] = [];
  // Only unambiguous reading preferences introduce an exclusion. "Without
  // rerunning the model" can be the very capability the reader is looking for.
  const negativeClause =
    /(?:\bavoid\b|\bskip\b|\bnot interested in\b|\bdon['’]t want to read about\b|\bnie interesuj(?:e|ą) mnie\b|\bnie chcę (?:czytać )?o\b|\bpomiń\s+)([^,;.!?\n]*?)(?=\s+\b(?:but|prefer|instead|ale|wolę|interesuje)\b|[,;.!?\n]|$)/giu;
  const wanted = text.replace(negativeClause, (_, phrase: string) => {
    avoided.push(phrase);
    return " ";
  });
  return { wanted, avoided };
}

type Document = { entry: CatalogEntry; angle: Set<string>; details: Set<string> };

function scoresFor(text: string, documents: Document[], focusTerms: Set<string>) {
  const query = terms(text);
  for (const term of focusTerms) query.delete(term);
  const scores = documents.map((document) => ({ ...document, sum: 0, hits: 0, rare: false }));
  for (const term of query) {
    const hits = scores
      .map((score) => ({
        score,
        weight: Math.max(tokenWeight(term, score.angle), 0.7 * tokenWeight(term, score.details)),
      }))
      .filter((hit) => hit.weight > 0);
    const specificity = Math.log(1 + (documents.length + 0.5) / (hits.length + 0.5));
    for (const { score, weight } of hits) {
      score.hits++;
      score.sum += weight * specificity;
      if (weight >= 0.65 && hits.length <= Math.max(1, documents.length / 4)) score.rare = true;
    }
  }
  return new Map(
    scores
      .filter((score) => score.hits >= 2 || (query.size <= 4 && score.rare))
      .map((score) => [score.entry, score.sum]),
  );
}

export function rankReadings(entries: CatalogEntry[], focus: Focus, intent = "") {
  const documents = entries.map((entry) => ({
    entry,
    angle: terms([entry.angle?.pl, entry.angle?.en, entry.title].join(" ")),
    details: terms([entry.description, entry.source, entry.format].join(" ")),
  }));
  const focusTerms = terms(`${focus.label} ${focus.id}`);
  function preference(text: string) {
    const { wanted, avoided } = splitIntent(text);
    const scores = scoresFor(wanted, documents, focusTerms);
    const excludes = new Set(
      avoided.flatMap((phrase) => [...scoresFor(phrase, documents, focusTerms).keys()]),
    );
    return { scores, excludes };
  }
  const request = preference(intent);
  const profile = preference(focus.context ?? "");
  return entries
    .flatMap((entry) => {
      const picked = focus.picks.includes(entry.id);
      const intentScore = request.scores.get(entry) ?? 0;
      const profileScore = profile.scores.get(entry) ?? 0;
      if (request.excludes.has(entry) || (profile.excludes.has(entry) && !picked && !intentScore)) return [];
      const match: "intent" | "profile" | "editorial" = intentScore
        ? "intent"
        : picked || profileScore
          ? "profile"
          : "editorial";
      return [{ entry, match, picked, intentScore, profileScore }];
    })
    .sort(
      (a, b) =>
        b.intentScore - a.intentScore ||
        Number(b.picked) - Number(a.picked) ||
        (a.picked && b.picked ? 0 : b.profileScore - a.profileScore),
    );
}
