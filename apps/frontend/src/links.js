// Splits message text into plain text and web links, so links can be shown as clickable
// without ever inserting HTML. Only http and https links are recognised.

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`]+/gi;
// Punctuation that usually ends a sentence rather than the link
const TRAILING = /[.,!?;:'"]+$/;

function trimLink(raw) {
  let link = raw.replace(TRAILING, "");
  // Keep a closing bracket only when the link opened one, as in a Wikipedia link
  while (link.endsWith(")") && (link.match(/\(/g) || []).length < (link.match(/\)/g) || []).length) {
    link = link.slice(0, -1).replace(TRAILING, "");
  }
  return link;
}

/**
 * Returns parts like { text } or { text, href, internal }.
 * internal is true for links to this site, which open inside the app (path is set).
 */
export function splitLinks(text, origin = globalThis.location?.origin) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const link = trimLink(match[0]);
    let url;
    try {
      url = new URL(link);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    const internal = Boolean(origin) && url.origin === origin;
    parts.push({ text: link, href: url.href, internal, path: internal ? url.pathname + url.search + url.hash : null });
    last = match.index + link.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
