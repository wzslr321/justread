import { AuthorizationError, CimdFetchError, type ConsentDescription, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";

/** A feed is opened by its key. The server keeps only the key's digest, which also names the feed in storage. */
export async function feedId(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const newKey = () => crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");

export type Feeds = {
  exists(feed: string): Promise<boolean>;
  any(): Promise<boolean>;
  create(feed: string): Promise<void>;
};

/** A second click must not send a form again: a feed starts once, and an answer to the connect page works once. */
const once = `onsubmit="if (this.sent) return false; this.sent = true"`;

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const page = (body: string) => `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>JustRead</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 30rem; margin: 3rem auto; padding: 0 1.25rem; color-scheme: light dark; }
  button, input { font: inherit; padding: 0.5rem 0.75rem; border-radius: 0.5rem; border: 1px solid; }
  input { width: 100%; box-sizing: border-box; margin: 0.5rem 0; }
  code { overflow-wrap: anywhere; }
  form { margin: 1.5rem 0; }
</style>
${body}`;
const html = (body: string, headers = new Headers(), status = 200) => {
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(page(body), { status, headers });
};

function choices(details: ConsentDescription, handle: string, started: boolean, problem = "") {
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "This app registered itself, so its name is not verified.";
  const answer = started
    ? `<label>Enter your feed's key.
    <input name="key" autocomplete="off" required></label>
  <button>Open my feed</button>`
    : `<p>This Worker has no feed yet. Start yours: your focuses, your readings and what you have read.</p>
  <button name="feed" value="new">Start a new feed</button>`;
  return `<h1>Connect ${escape(details.clientName)} to JustRead</h1>
<p>${origin} Access will be sent to <strong>${escape(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>" : ""}
${problem && `<p role="alert"><strong>${escape(problem)}</strong></p>`}
<form method="post" ${once}><input type="hidden" name="handle" value="${escape(handle)}">
  ${answer}
</form>`;
}

/**
 * The page a reader sees when they connect: open the Worker's feed with its key, or start it if there is none yet.
 * Nobody signs in. The key is the only thing that opens a feed, and a new feed's key is shown once.
 */
export async function connect(request: Request, oauth: OAuthHelpers, feeds: Feeds): Promise<Response> {
  try {
    if (request.method === "GET") {
      const asked = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(asked);
      const consent = await oauth.beginConsent(asked);
      return html(choices(details, consent.handle, await feeds.any()), consent.headers);
    }

    const form = await request.formData();
    const startsNew = form.get("feed") === "new";
    const key = startsNew ? newKey() : String(form.get("key") ?? "").trim();
    const feed = await feedId(key);
    const approved = await oauth.approveConsent(request, String(form.get("handle")));

    if (startsNew ? await feeds.any() : !(await feeds.exists(feed))) {
      // The handle works once, so a refused answer starts the page again with a fresh one.
      const [details, consent] = [await oauth.describeConsent(approved.request), await oauth.beginConsent(approved.request)];
      const problem = startsNew ? "This Worker already has a feed." : "No feed has this key.";
      return html(choices(details, consent.handle, true, problem), consent.headers);
    }

    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: feed,
      metadata: {},
      scope: approved.request.scope,
      props: { feed },
    });
    if (!startsNew) {
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    // Last, so that a failure before this point leaves the Worker free to start its feed again.
    await feeds.create(feed);
    return html(
      `<h1>Your feed is ready</h1>
<p>This key opens it from another account or app. It is shown only now, so keep it somewhere safe.</p>
<p><code>${escape(key)}</code></p>
<p><a href="${escape(redirectTo)}">Continue</a></p>`,
      approved.headers,
    );
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectTo) return Response.redirect(error.redirectTo, 302);
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const message = error instanceof AuthorizationError ? error.description : "This app could not be verified.";
      return html(`<h1>This page has expired</h1><p>${escape(message)}</p><p>Go back to the app and connect again.</p>`, undefined, 400);
    }
    throw error;
  }
}

/**
 * Starts the Worker's feed for a client that cannot show the connect page, such as the desktop extension.
 * The reader gets the feed's own address to paste into that client.
 */
export async function startFeed(request: Request, feeds: Feeds): Promise<Response> {
  if (await feeds.any()) {
    return html(
      `<h1>This Worker already has a feed</h1>
<p>A JustRead Worker holds one feed, and only its key opens it. For a feed of your own, deploy your own Worker.</p>`,
      undefined,
      403,
    );
  }
  if (request.method !== "POST") {
    return html(`<h1>Start a JustRead feed</h1>
<p>You get a feed of your own and an address for it. Paste the address into the JustRead extension in Claude Desktop.</p>
<form method="post" ${once}><button>Start a new feed</button></form>`);
  }
  const key = newKey();
  await feeds.create(await feedId(key));
  return html(`<h1>Your feed is ready</h1>
<p>This is its address. It is shown only now, and whoever has it can read the feed and add to it.</p>
<p><code>${escape(new URL(`/mcp/${key}`, request.url).href)}</code></p>`);
}
