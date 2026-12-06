const pages = new Map([["/", "landing"], ["/try", "reader"], ["/try/card", "card"]]);

export function publicPage(path, templates) {
  const name = pages.get(path);
  if (!name) return null;
  const frames = name === "reader" ? "frame-src 'self'" : "frame-src 'none'";
  const parents = name === "card" ? "frame-ancestors 'self'" : "frame-ancestors 'none'";
  return { body: templates[name], headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; ${frames}; ${parents}`
  } };
}
