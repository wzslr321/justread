// These words describe a reading request rather than the subject of a reading.
const stopWords = new Set((
  "a an and are as at be by can do does for from how i in into is it me my of on or our read " +
  "reading some something that the their there this to was what when which with would about want " +
  "please explain useful article agent agents eval evals model models learn interested " +
  "albo ale artykul artykulow bez bo chcialbym chce co cos czy czym dla dlaczego do gdy gdzie " +
  "i interesuje jak jaka jakie jakis jest jestem kiedy ktory ktore mam material mi mnie moze na nad " +
  "nie o od oraz po pod prosze przez przy sa sie tak ten to tym w we z za ze tekst poczytac " +
  "agenta agentow agentami agentach modelu modeli"
).split(/\s+/));

function terms(text) {
  const normalized = text.toLowerCase().replaceAll("ł", "l").normalize("NFKD").replace(/\p{M}/gu, "");
  const words = normalized.match(/[\p{L}\d]+/gu) ?? [];
  return new Set(words.filter(word => word.length > 1 && !stopWords.has(word)));
}

// Exact terms have full weight. A shared, long prefix is weaker evidence and
// accommodates inflections in Polish and English without a topic dictionary.
function tokenWeight(query, document) {
  if (document.has(query)) return 1;
  if (query.length < 5) return 0;
  for (const word of document) {
    const shorter = Math.min(query.length, word.length);
    if (shorter >= 5 && query.slice(0, shorter - 1) === word.slice(0, shorter - 1)) return 0.65;
  }
  return 0;
}

function splitIntent(text) {
  const avoided = [];
  // Only unambiguous reading preferences introduce an exclusion. "Without
  // rerunning the model" can be the very capability the reader is looking for.
  const negativeClause = /(?:\bavoid\b|\bskip\b|\bnot interested in\b|\bdon['’]t want to read about\b|\bnie interesuj(?:e|ą) mnie\b|\bnie chcę (?:czytać )?o\b|\bpomiń\s+)([^,;.!?\n]*?)(?=\s+\b(?:but|prefer|instead|ale|wolę|interesuje)\b|[,;.!?\n]|$)/giu;
  const wanted = text.replace(negativeClause, (_, phrase) => {
    avoided.push(phrase);
    return " ";
  });
  return { wanted, avoided };
}

function scorer(text, documents, focus) {
  const query = terms(text);
  for (const term of terms(focus.label + " " + focus.id.replaceAll("-", " "))) query.delete(term);
  const scores = documents.map(() => ({ sum: 0, hits: 0, rare: false }));
  for (const term of query) {
    const weights = documents.map(document => Math.max(
      tokenWeight(term, document.angle),
      0.7 * tokenWeight(term, document.details)
    ));
    const frequency = weights.filter(Boolean).length;
    if (!frequency) continue;
    const specificity = Math.log(1 + (documents.length + 0.5) / (frequency + 0.5));
    weights.forEach((weight, i) => {
      if (!weight) return;
      scores[i].hits++;
      scores[i].sum += weight * specificity;
      if (weight >= 0.65 && frequency <= Math.max(1, documents.length / 4)) scores[i].rare = true;
    });
  }
  return scores.map(score => {
    const supported = score.hits >= 2 || (query.size <= 4 && score.rare);
    return supported ? score.sum : 0;
  });
}

export function rankReadings(entries, focus, intent) {
  const documents = entries.map(entry => ({
    angle: terms([entry.angle?.pl, entry.angle?.en, entry.title].filter(Boolean).join(" ")),
    details: terms([entry.description, entry.source, entry.format].join(" "))
  }));
  const { wanted, avoided } = splitIntent(intent ?? "");
  const intentScores = scorer(wanted, documents, focus);
  const exclusions = avoided.map(phrase => scorer(phrase, documents, focus));
  const preference = splitIntent(focus.context ?? "");
  const profileScores = scorer(preference.wanted, documents, focus);
  const profileExclusions = preference.avoided.map(phrase => scorer(phrase, documents, focus));
  return entries.map((entry, index) => {
    const picked = focus.picks.includes(entry.id);
    const match = intentScores[index] ? "intent" : picked || profileScores[index] ? "profile" : "editorial";
    return { entry, index, match, picked, intentScore: intentScores[index], profileScore: profileScores[index] };
  }).filter(({ index, picked, intentScore }) => !exclusions.some(scores => scores[index] > 0) &&
    (picked || intentScore > 0 || !profileExclusions.some(scores => scores[index] > 0)))
    .sort((a, b) => b.intentScore - a.intentScore || Number(b.picked) - Number(a.picked) ||
    (a.picked && b.picked ? a.index - b.index : b.profileScore - a.profileScore) || a.index - b.index);
}
