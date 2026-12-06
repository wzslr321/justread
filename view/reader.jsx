function sourceLinks(article) {
  const links = new Map([[article.url, "Czytaj oryginał"]]);
  for (const { url, label } of article.links ?? []) links.set(url, label);
  return [...links].filter(([url]) => {
    if (!URL.canParse(url)) return false;
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  });
}

export function Reader({
  selection,
  filters,
  busy,
  error,
  canRetry,
  canRestart,
  onFocus,
  onNext,
  onToggleShort,
  onRestart,
  onResetTime,
  onRetry,
  onOpen,
}) {
  const article = selection?.article;
  const sources = article ? sourceLinks(article) : [];
  const limited = filters.maxMinutes != null || filters.length !== "any";
  const short = filters.length === "short" || (filters.maxMinutes ?? Infinity) <= 5;

  return (
    <main class="reader" aria-label="JustRead">
      {selection && (
        <div class="reader-filters" id="focuses" role="group" aria-label="Wybór lektury">
          {selection.focuses.map((focus) => {
            const selected = focus.id === selection.activeFocus;
            return (
              <button
                key={focus.id}
                class="btn"
                data-variant={selected ? "primary" : "outline"}
                type="button"
                aria-pressed={selected}
                disabled={busy}
                onClick={() => onFocus(focus.id)}
              >
                {focus.label}
              </button>
            );
          })}
          {selection.activeFocus && (
            <button
              class="btn"
              data-variant={short ? "secondary" : "ghost"}
              id="quick-time"
              type="button"
              aria-pressed={short}
              disabled={busy}
              onClick={onToggleShort}
            >
              Do {Math.min(5, filters.maxMinutes ?? 5)} min
            </button>
          )}
        </div>
      )}

      <div id="result" aria-busy={busy} aria-live="polite">
        {article && (
          <article class="card" aria-labelledby="headline">
            <header>
              <p id="metadata">
                {article.source} · {article.format}{" "}
                <span class="badge" data-variant="secondary">
                  {article.minutes} min
                </span>
              </p>
              <h2 id="headline">{article.title}</h2>
            </header>
            <section>
              <p>{article.description}</p>
            </section>
            <footer class="reader-actions">
              <div class={sources.length > 1 ? "source-list" : undefined}>
                {sources.map(([url, label], index) => (
                  <a
                    key={url}
                    id={index === 0 ? "open" : undefined}
                    class="btn"
                    data-variant={sources.length > 1 ? "link" : "primary"}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => onOpen(url, event)}
                  >
                    {label} <span aria-hidden="true">↗</span>
                  </a>
                ))}
              </div>
              <button
                type="button"
                class="btn"
                data-variant="outline"
                id="next"
                disabled={busy}
                onClick={onNext}
              >
                Daj inną
              </button>
            </footer>
          </article>
        )}
        {selection && !article && (
          <div class="reader-empty">
            <p id="empty">Brak kolejnej lektury w tym wyborze.</p>
            {canRestart && (
              <button type="button" class="btn" data-variant="outline" disabled={busy} onClick={onRestart}>
                Wróć do pierwszej
              </button>
            )}
            {limited && (
              <button type="button" class="btn" data-variant="outline" disabled={busy} onClick={onResetTime}>
                Dowolna długość
              </button>
            )}
          </div>
        )}
        {!selection && !error && <p>Ładowanie lektury…</p>}
      </div>
      {error && (
        <div role="alert" id="error">
          {error}{" "}
          {canRetry && (
            <button type="button" class="btn" data-variant="link" disabled={busy} onClick={onRetry}>
              Spróbuj ponownie
            </button>
          )}
        </div>
      )}
    </main>
  );
}
