// The convenience map's data as the public site serves it: what the first view needs inline, and each block's minutes
// on demand. Bryan, 2026-12-05: "Every page on site must work quickly on mobile and every interaction needs to feel
// smooth. Always. Site rules."
//
// data.json (tools/travel/convenience-map.py --site) carries every block's minutes for every trip type and mode
// (rows, about 850 KB compressed), but the map shades every trip type by its share of people (tshare, the school and
// work shares), so a block's minutes are read only when a reader opens that block's panel. So the page carries, per
// block and trip type, only whether the trip exists ([] for a trip, null for none) and work's full row (its commuters
// and share feed the counts). The minutes go in rows/<n>.json beside the page, ROWS_CHUNK blocks to a file, and the
// page fetches a block's file when its panel opens (tools/travel/convenience-map.html, needRows()). The figure pages
// (convenience-overview, convenience-highlights) draw no block panel, so they get the light rows and no files.
//
// The shares (tshare) hold, per driving choice, trip type and block, the share of people for each set of modes. The
// page opens on the typical choice (params.competitive), so it carries only that one's; each other choice's go in
// tshare/<cut>.json beside the page (data.tshare_files names them), fetched when the reader picks it
// (tools/travel/convenience-map.html, needShare()).
//
// Muni's per-line wait and crowding table (params.muni_waits.adjust, about 110 KB compressed) feeds the About text at
// build time and nothing on the page, so it goes too; its setting stays.

export const ROWS_CHUNK = 64;

/** data.json, light: { data, chunks, shares } with chunks[n] the full rows of blocks n*ROWS_CHUNK onward and shares[cut]
 * each other driving choice's tshare (chunked only). */
export function liteData(D, { chunked = true } = {}) {
  const wk = D.kinds.findIndex((k) => (Array.isArray(k) ? k[0] : k) === "work");
  const rows = D.rows.map((r) => r.map((c, ki) => (c == null ? null : ki === wk ? c : [])));
  const out = { ...D, rows };
  if (D.params && D.params.muni_waits && D.params.muni_waits.adjust) {
    const { adjust, ...rest } = D.params.muni_waits;
    out.params = { ...D.params, muni_waits: rest };
  }
  const chunks = [], shares = {};
  if (chunked) {
    out.rows_chunk = ROWS_CHUNK;
    for (let i = 0; i < D.rows.length; i += ROWS_CHUNK) chunks.push(D.rows.slice(i, i + ROWS_CHUNK));
    const keep = D.params && D.params.competitive != null ? String(D.params.competitive) : null;
    if (D.tshare && keep && D.tshare[keep]) {
      out.tshare = { [keep]: D.tshare[keep] };
      for (const c of Object.keys(D.tshare).sort()) if (c !== keep) shares[c] = D.tshare[c];
      out.tshare_files = Object.keys(shares);
    }
  }
  return { data: out, chunks, shares };
}

const EMBED_DATA = "window.CM_DATA = ";

/** A convenience figure page (convenience-overview.html's template) with its inline data made light. */
export function liteEmbed(html) {
  const a = html.indexOf(EMBED_DATA);
  if (a < 0) return html;
  const s = a + EMBED_DATA.length, e = html.indexOf(";</script>", s);
  if (e < 0) throw new Error("convenience figure page: no end to its inline data");
  const D = JSON.parse(html.slice(s, e));
  if (!Array.isArray(D.rows) || !Array.isArray(D.kinds)) return html;
  const blob = JSON.stringify(liteData(D, { chunked: false }).data).replace(/</g, "\\u003c");
  return html.slice(0, s) + blob + html.slice(e);
}
