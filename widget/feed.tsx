import { useEffect, useEffectEvent, useId, useRef, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import type { Feed, Reading } from "../src/contract.ts";
import { copy } from "./copy.ts";
import { useFeed } from "./use-feed.ts";

/** Reading time sits in a narrow rail on the left; everything else lines up beside it. */
const RAIL = "grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3.5";
const BESIDE_RAIL = "col-start-2";
const PROSE = "text-[0.9375rem]/[1.55] text-pretty";

/** Polish typesetting keeps one-letter words ("w", "i", "z") with the word that follows. */
const tidy = (text: string) => text.replace(/(?<=^|\s)([aiouwz])\s/gi, "$1 ");

export function ReadingFeed() {
  const { feed, loading, failed, visited, retry, filter, more, open, discuss } = useFeed();

  if (!feed) {
    return <main className="py-1">{failed ? <Failure onRetry={retry} /> : <Placeholders count={3} />}</main>;
  }

  return (
    <main className="flex max-w-2xl flex-col gap-7 py-1">
      <Filters feed={feed} onChange={filter} />

      {failed !== "replace" && feed.readings.length > 0 && (
        <ol
          aria-busy={loading === "replace"}
          className={cn("flex flex-col gap-7 transition-opacity", loading === "replace" && "opacity-40")}
        >
          {feed.readings.map((reading) => (
            <Row
              key={reading.id}
              reading={reading}
              visited={visited.has(reading.id)}
              onOpen={open}
              onDiscuss={discuss}
            />
          ))}
        </ol>
      )}

      {failed ? (
        <Failure onRetry={retry} />
      ) : loading === "append" ? (
        <Placeholders count={2} />
      ) : loading ? null : feed.more ? (
        <More onMore={more} />
      ) : (
        <p className={cn(RAIL, "text-sm text-muted-foreground")}>
          <span className={BESIDE_RAIL}>
            {feed.readings.length ? copy.end(feed.maxMinutes) : feed.maxMinutes ? copy.nothingFits : copy.nothingYet}
          </span>
        </p>
      )}
    </main>
  );
}

function Filters({ feed, onChange }: { feed: Feed; onChange: ReturnType<typeof useFeed>["filter"] }) {
  const limits = [...new Set([5, 15, feed.maxMinutes ?? 5])].sort((a, b) => a - b);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={2}
        aria-label={copy.focus}
        className="flex-wrap"
        value={feed.focus}
        onValueChange={(focus) => focus && onChange({ focus })}
      >
        {feed.focuses.map((focus) => (
          <ToggleGroupItem
            key={focus.id}
            value={focus.id}
            className="rounded-full px-3.5 shadow-none data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {focus.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={1.5}
        aria-label={copy.timeLimit}
        value={String(feed.maxMinutes ?? "")}
        onValueChange={(minutes) => onChange({ maxMinutes: minutes ? Number(minutes) : null })}
      >
        {limits.map((minutes) => (
          <ToggleGroupItem
            key={minutes}
            value={String(minutes)}
            className="h-7 rounded-full px-2.5 text-[0.8125rem] font-normal text-muted-foreground shadow-none data-[state=on]:border-transparent data-[state=on]:font-medium"
          >
            {copy.upTo(minutes)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** Closed, a reading shows what it is about. A tap anywhere on it opens the note. */
function Row(props: {
  reading: Reading;
  visited: boolean;
  onOpen: (event: MouseEvent, url: string, id?: string) => void;
  onDiscuss?: (reading: Reading) => void;
}) {
  const { reading, visited, onOpen, onDiscuss } = props;
  const [expanded, setExpanded] = useState(false);
  const note = useId();
  const sources = reading.links ?? [];
  const link = { target: "_blank", rel: "noreferrer" };

  return (
    <li>
      <div className={cn(RAIL, "relative")}>
        <Minutes value={reading.minutes} />
        <div>
          <div className="flex items-start justify-between gap-3">
            <h2 className={cn("text-[1.0625rem]/[1.35] font-semibold text-balance", visited && "text-muted-foreground")}>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={note}
                className="rounded-sm text-left outline-none after:absolute after:inset-0 after:cursor-pointer focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={() => setExpanded(!expanded)}
              >
                {tidy(reading.title)}
              </button>
            </h2>
            <Chevron className={cn("mt-1 transition-transform", expanded && "rotate-180")} />
          </div>
          <p className="mt-1 text-sm">
            <span className="font-medium">{reading.source}</span>
            <span className="sr-only">, </span>
            <span className="ml-2 text-muted-foreground">{reading.format}</span>
          </p>
          {reading.angle && <p className={cn(PROSE, "mt-2 text-foreground/80")}>{tidy(reading.angle)}</p>}
        </div>
      </div>

      <div id={note} hidden={!expanded} className={cn(RAIL, "mt-3")}>
        <div className={cn(BESIDE_RAIL, "flex flex-col items-start gap-3.5")}>
          <p className={PROSE}>{tidy(reading.description)}</p>

          {sources.length > 0 && (
            <ul aria-label={copy.sources} className="flex flex-col gap-1.5 text-sm">
              {sources.map((source) => (
                <li key={source.url}>
                  <a
                    {...link}
                    href={source.url}
                    className="underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
                    onClick={(event) => onOpen(event, source.url, reading.id)}
                  >
                    {source.label}
                  </a>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            {/* A synthesis has no single original; its sources are the links above. */}
            {!sources.some((source) => source.url === reading.url) && (
              <Button asChild size="sm" className="rounded-full pointer-coarse:h-10">
                <a {...link} href={reading.url} onClick={(event) => onOpen(event, reading.url, reading.id)}>
                  {copy.open}
                </a>
              </Button>
            )}
            {onDiscuss && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full shadow-none pointer-coarse:h-10"
                onClick={() => onDiscuss(reading)}
              >
                {copy.discuss}
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function Minutes({ value }: { value: number }) {
  const inHours = value >= 100;

  return (
    <p className="text-right">
      <span className="block text-[1.75rem]/[1.4375rem] font-semibold tracking-tight tabular-nums">
        {inHours ? Math.round(value / 60) : value}
      </span>
      <span className="text-xs text-muted-foreground">{inHours ? copy.hours : copy.minutes}</span>
    </p>
  );
}

function Chevron({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4 shrink-0 text-muted-foreground", className)}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** A real button, pressed for you when you scroll down to it. */
function More({ onMore }: { onMore: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const whenVisible = useEffectEvent(onMore);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && whenVisible());
    if (button.current) observer.observe(button.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={RAIL}>
      <Button
        ref={button}
        variant="outline"
        size="sm"
        className={cn(BESIDE_RAIL, "w-fit rounded-full shadow-none")}
        onClick={onMore}
      >
        {copy.more}
      </Button>
    </div>
  );
}

function Failure({ onRetry }: { onRetry?: () => void }) {
  return (
    <div role="alert" className={RAIL}>
      <p className={cn(BESIDE_RAIL, "text-sm")}>{copy.failed}</p>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          className={cn(BESIDE_RAIL, "mt-2 w-fit rounded-full shadow-none")}
          onClick={onRetry}
        >
          {copy.retry}
        </Button>
      )}
    </div>
  );
}

function Placeholders({ count }: { count: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-7">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={RAIL}>
          <Skeleton className="ml-auto size-7" />
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
