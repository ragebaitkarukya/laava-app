/** Turning a web page's HTML into the words a reader would read. */

/** A page's readable text: its title and the words of its main content, without menus, scripts or footers. */
export function readableText(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of doc.querySelectorAll('script, style, noscript, svg, nav, header, footer, aside, form, iframe, [aria-hidden="true"], [role="navigation"], .cookie, .advert, .ad')) el.remove();
  const main = doc.querySelector('article') ?? doc.querySelector('main') ?? doc.body;
  const blocks = [...(main?.querySelectorAll('h1, h2, h3, h4, p, li, td, blockquote, pre') ?? [])]
    .map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .filter((text) => text.length > 1);
  // Fall back to all the text when the page has no paragraphs (a plain text page).
  const text = (blocks.length ? [...new Set(blocks)].join('\n') : (main?.textContent ?? '').replace(/\s+/g, ' ')).trim();
  return { title: doc.title.trim(), text };
}
