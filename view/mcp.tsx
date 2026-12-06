import { Badge, Box, Button, Card, Flex, Heading, Link, Text, Theme } from "@radix-ui/themes";
import "@radix-ui/themes/tokens/base.css";
import "@radix-ui/themes/tokens/colors/gray.css";
import "@radix-ui/themes/tokens/colors/slate.css";
import "@radix-ui/themes/components.css";
import "@radix-ui/themes/utilities.css";
import { useRef, type MouseEventHandler, type UIEvent } from "react";
import { createRoot } from "react-dom/client";
import type { Article } from "../contract.ts";
import { useReading } from "./use-reading.ts";

type OpenSource = MouseEventHandler<HTMLAnchorElement>;

function ReadingCard({ article, openSource }: { article: Article; openSource: OpenSource }) {
  const linkProps = { target: "_blank", rel: "noopener noreferrer", onClick: openSource };
  const sources = new Map(article.links?.map(({ url, label }) => [url, label]));
  if (sources.size && !sources.has(article.url)) sources.set(article.url, "Czytaj oryginał");
  return (
    <Card size="2" asChild>
      <article>
        <Flex direction="column" gap="2">
          <Flex gap="2" wrap="wrap" align="center">
            <Text size="1" color="gray">
              {article.source} · {article.format}
            </Text>
            <Badge color="gray">{article.minutes} min</Badge>
          </Flex>
          <Heading as="h2" size="4" wrap="pretty">
            {sources.size ? (
              article.title
            ) : (
              <Link highContrast underline="hover" href={article.url} {...linkProps}>
                {article.title}{" "}
                <Text size="2" aria-hidden="true">
                  ↗
                </Text>
              </Link>
            )}
          </Heading>
          {article.preview && article.preview !== article.description ? (
            <details>
              <summary>
                <Text size="2">{article.preview}</Text>
              </summary>
              <Text as="p" size="2" mt="2">
                {article.description}
              </Text>
            </details>
          ) : (
            <Text as="p" size="2">
              {article.description}
            </Text>
          )}
          {sources.size > 0 && (
            <Flex gapX="3" gapY="1" wrap="wrap">
              {[...sources].map(([url, label]) => (
                <Link key={url} size="2" href={url} {...linkProps}>
                  {label} <span aria-hidden="true">↗</span>
                </Link>
              ))}
            </Flex>
          )}
        </Flex>
      </article>
    </Card>
  );
}

function ReadingList({
  articles,
  more,
  openSource,
}: {
  articles: Article[];
  more?: () => void;
  openSource: OpenSource;
}) {
  const lastTop = useRef(0);
  function onScroll(event: UIEvent<HTMLDivElement>) {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    const movedDown = scrollTop > lastTop.current;
    lastTop.current = scrollTop;
    if (movedDown && scrollHeight - scrollTop - clientHeight < 72) more?.();
  }
  return (
    <Box
      role="region"
      aria-label="Propozycje do czytania"
      tabIndex={0}
      onScroll={onScroll}
      maxHeight={{ initial: "24rem", sm: "28rem" }}
      overflowY="auto"
      p="1"
    >
      <Flex direction="column" gap="2">
        {articles.map((article) => (
          <ReadingCard key={article.id} article={article} openSource={openSource} />
        ))}
      </Flex>
    </Box>
  );
}

function ReadingApp() {
  const { appearance, feed, busy, short, change, more, toggleTime, openSource, message, retry } =
    useReading();
  const query = feed?.query ?? {};
  const timeLimited =
    query.maxMinutes !== undefined || (query.length !== undefined && query.length !== "any");
  return (
    <Theme appearance={appearance} accentColor="gray" grayColor="slate" hasBackground={false}>
      <Flex asChild direction="column" gap="2" p="1" mx="auto" maxWidth="42rem">
        <main aria-label="JustRead" aria-busy={busy}>
          {feed && (
            <Flex role="group" aria-label="Wybór lektury" align="center" wrap="wrap" gap="2" px="1">
              {feed.focuses.map(({ id, label }) => (
                <Button
                  key={id}
                  radius="full"
                  highContrast
                  variant={id === query.focus ? "solid" : "surface"}
                  aria-pressed={id === query.focus}
                  onClick={() => change({ focus: id })}
                >
                  <Text truncate title={label}>
                    {label}
                  </Text>
                </Button>
              ))}
              {query.focus && (
                <Button
                  radius="full"
                  variant={short ? "soft" : "ghost"}
                  aria-pressed={short}
                  onClick={toggleTime}
                >
                  Do {Math.min(5, query.maxMinutes ?? 5)} min
                </Button>
              )}
            </Flex>
          )}
          {feed &&
            (feed.articles.length ? (
              <ReadingList
                key={JSON.stringify(feed.query)}
                articles={feed.articles}
                openSource={openSource}
                more={busy || message ? undefined : more}
              />
            ) : (
              <Flex direction="column" align="start" gap="2" p="2">
                <Text>Brak kolejnej lektury w tym wyborze.</Text>
                {(query.exclude?.length || query.readingId || query.after) && (
                  <Button variant="surface" onClick={() => change({ exclude: undefined })}>
                    Wróć do pierwszej
                  </Button>
                )}
                {timeLimited && (
                  <Button
                    variant="surface"
                    onClick={() => change({ length: undefined, maxMinutes: undefined })}
                  >
                    Dowolna długość
                  </Button>
                )}
              </Flex>
            ))}
          {!feed && !message && <Text role="status">Ładowanie lektur…</Text>}
          {feed?.nextCursor && !retry && (
            <Button variant="surface" loading={busy} onClick={more}>
              Pokaż więcej
            </Button>
          )}
          {message && (
            <Flex role="alert" gap="2" align="center" wrap="wrap">
              <Text>{message}</Text>
              {retry && (
                <Button variant="surface" disabled={busy} onClick={retry}>
                  Spróbuj ponownie
                </Button>
              )}
            </Flex>
          )}
        </main>
      </Flex>
    </Theme>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<ReadingApp />);
