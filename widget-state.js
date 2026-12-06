const maxSaved = 12;
export const maxRead = 32;
const idPattern = /^[a-z0-9][a-z0-9-]{0,99}$/;
const emptyState = () => ({ saved: [], recent: null, read: [] });

function isReference(value) {
  return value && typeof value.id === 'string' && typeof value.focus === 'string' &&
    idPattern.test(value.id) && idPattern.test(value.focus) &&
    typeof value.title === 'string' && value.title.length > 0 && value.title.length <= 500;
}

function decode(value) {
  if (value?.version !== 1 || !Array.isArray(value.saved)) return emptyState();
  return {
    saved: value.saved.filter(isReference).slice(0, maxSaved),
    recent: isReference(value.recent) ? value.recent : null,
    read: Array.isArray(value.read) ? value.read.filter(isReference).slice(0, maxRead) : [],
  };
}

export { maxSaved };

// The MCP protocol has no cross-host personal storage. Prefer the host-owned
// widget snapshot; browser session storage only spans this frame origin and tab.
export function createReadingShelf(browser, hostName) {
  // Keep the storage identity of existing installs and bookmarked web readers.
  const scope = hostName === "JustRead web" ? "Reading Pilot web" : hostName;
  const key = `reading-pilot:shelf:v1:${scope}`;
  let session;
  let state = emptyState();
  let mode = 'memory';
  try {
    session = browser.sessionStorage;
    const probe = `${key}:probe`;
    session.setItem(probe, '1');
    session.removeItem(probe);
    mode = 'session';
  } catch { session = undefined; }
  if (typeof browser.openai?.setWidgetState === 'function') mode = 'widget';

  function refresh() {
    try {
      if (mode === 'widget') {
        const snapshot = browser.openai.widgetState?.privateContent?.readingPilot;
        if (snapshot) state = decode(snapshot);
      } else if (mode === 'session') {
        state = decode(JSON.parse(session.getItem(key) ?? 'null'));
      }
    } catch { /* An unreadable snapshot must not prevent reading. */ }
    return state;
  }
  refresh();

  let writes = Promise.resolve();
  async function write(change) {
    const next = change(refresh());
    const snapshot = { version: 1, ...next };
    if (mode === 'widget') {
      try {
        const previous = browser.openai.widgetState ?? {};
        await browser.openai.setWidgetState({
          ...previous, privateContent: { ...previous.privateContent, readingPilot: snapshot },
        });
      } catch { mode = session ? 'session' : 'memory'; }
    }
    if (mode === 'session') {
      try { session.setItem(key, JSON.stringify(snapshot)); }
      catch { mode = 'memory'; }
    }
    state = next;
    return state;
  }

  function update(change) {
    const next = writes.then(() => write(change));
    writes = next.catch(() => {});
    return next;
  }

  return { get state() { return state; }, get mode() { return mode; }, update, refresh };
}
