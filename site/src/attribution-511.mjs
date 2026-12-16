// The tag line every figure built on 511 data carries beside it: Muni's stop observations, occupancy readings and
// GTFS-realtime feeds all come through the 511 SF Bay API, and the 511 Data Disseminator Agreement §5(b) asks for
// "Data provided by 511.org", linked to http://www.511.org, in visual proximity to the data. It sits beside the
// figure's own source line, never in place of it, and "511" appears in none of our own branding.
// tests/attribution-511-test.mjs holds every page and story frame that shows 511 data to it.

export const ATTR_511_HREF = "http://www.511.org";
/** The line's link, for a source line that already runs inline. */
export const ATTR_511_LINK = `<a href="${ATTR_511_HREF}">Data provided by 511.org</a>`;
/** The line on its own, under a figure. Styled inline so it looks the same on every page that prints it. */
export const ATTR_511 = `<p class="attr-511" style="font-size: 0.78rem; color: var(--muted, #5b6470); margin: 4px 0 0;">${ATTR_511_LINK}</p>`;
/** Whether a source line or list cites a 511 dataset, so the tag line goes beside it. */
export const cites511 = (html) => /511\.org\/open-data/.test(String(html));
