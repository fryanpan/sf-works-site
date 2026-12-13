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
// (tools/travel/convenience-map.html, needShare()). The same goes for each other choice's own block (map.json's
// "cut1.1", "cut2.4": high school's, work's and the mode sets' shares under that choice), about 100 KB compressed each
// on the ratio curve: the page keeps a stub ({cut, deferred: true}) so the picker still offers the choice, and the
// choice's file carries { tshare, alt } (Bryan's page budget, 2026-12-05; coordinator, 2026-12-13: load Easy and Paid
// "on demand, the same way the other share files load"). "cut2" stays inline: it is high school's default (the page's
// D.cut2), read on first view.
//
// Muni's per-line wait and crowding table (params.muni_waits.adjust, about 110 KB compressed) feeds the About text at
// build time and nothing on the page, so it goes too; its setting stays.

export const ROWS_CHUNK = 64;
const INLINE_CUT = "cut2";   // high school's default cut, read on first view

/** data.json, light: { data, chunks, shares } with chunks[n] the full rows of blocks n*ROWS_CHUNK onward ({ rows, ts }
 * with those blocks' typical sets of modes where the page carries only the all-modes value), and shares[cut]
 * each other driving choice's tshare, or { tshare, alt } where that choice's own block is deferred too (chunked only). */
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
    const keep = D.params && D.params.competitive != null ? String(D.params.competitive) : null;
    if (D.tshare && keep && D.tshare[keep]) {
      out.tshare = { [keep]: D.tshare[keep] };
      for (const c of Object.keys(D.tshare).sort()) {
        if (c === keep) continue;
        const k = "cut" + c, alt = D[k];
        if (k !== INLINE_CUT && alt && alt.cut != null && String(alt.cut) === c) {
          shares[c] = { tshare: D.tshare[c], alt };
          out[k] = { cut: alt.cut, deferred: true };
        } else shares[c] = D.tshare[c];
      }
      // The typical choice's own shares hold, per block and trip type, one value for each set of modes (7). With every
      // mode checked and the overall best shown, which is how the page opens, only the all-modes value is read, so the
      // page carries that one number, and the full sets go in tshare/<typical>.json, fetched when the reader unchecks a
      // mode or picks one mode (convenience-map.html, needModes()); about 430 KB of the page's 770 KB brotli.
      const all = {};
      for (const [k, a] of Object.entries(D.tshare[keep])) all[k] = Array.isArray(a) ? a.map((v) => (Array.isArray(v) && v.length === 7 ? v[6] : v)) : a;
      out.tshare = { [keep]: all };
      shares[keep] = D.tshare[keep];
      out.tshare_modes = keep;
      out.tshare_files = Object.keys(shares);
    }
    // A block's panel names each mode's share for that block, so each rows file also carries its blocks' sets of modes
    // ({ rows, ts }): a tap fetches its own block's, not the whole file.
    for (let i = 0; i < D.rows.length; i += ROWS_CHUNK) {
      const rows = D.rows.slice(i, i + ROWS_CHUNK);
      if (!out.tshare_modes) { chunks.push(rows); continue; }
      const ts = {};
      for (const [k, a] of Object.entries(D.tshare[out.tshare_modes])) if (Array.isArray(a)) ts[k] = a.slice(i, i + ROWS_CHUNK);
      chunks.push({ rows, ts });
    }
    // High school is always read at its own cut ("cut2", the page's C.altS: convenience-map-core.js schShare()), so the
    // top-level high school shares at 1.5x (school.high.share, subsets.high) are never read on the page, and work is
    // never counted at 2x, so cut2's work subsets aren't either; each is left out (about 470 KB raw, 100 KB gzipped). Student
    // counts stay: they weight high school's figures. Another time of day's file brings its own full copies.
    const hs = D[INLINE_CUT];
    if (hs && hs.high_share && hs.subsets && hs.subsets.high) {
      if (D.school && D.school.high) { const { share, ...high } = D.school.high; out.school = { ...D.school, high }; }
      if (D.subsets && D.subsets.high) { const { high, ...rest } = D.subsets; out.subsets = rest; }
      const { work, ...sub } = hs.subsets;
      out[INLINE_CUT] = { ...hs, subsets: sub };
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
