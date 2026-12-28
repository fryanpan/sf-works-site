// Mermaid (mermaid.js.org) draws a page's ```mermaid blocks in the reader's browser, from the CDN, pinned to a major
// version. The theme uses the site's sans font and calm neutrals so the diagrams match the page.
//
// On a laptop each diagram is drawn as Mermaid lays it out. Mermaid shrinks a diagram wider than its box, which on a
// phone took the words down to 3px, so at PHONE wide or less a diagram whose words would come out under MIN_PX is
// drawn again: top to bottom, its words wrapped narrower and its boxes closer together, at the roomiest setting that
// keeps the words at MIN_PX. Nothing is edited in the page's text.
// tests/mermaid-phone-text-browser-test.mjs holds both.

const PHONE = 700, FONT = 14, MIN_PX = 12;

/**
 * A flowchart's source, rearranged for a narrow screen. It runs in the browser, so it stands alone.
 *   - It runs top to bottom, subgraphs included.
 *   - Three or more plain inputs to one step are listed in one box with one arrow, not drawn side by side.
 *   - An arrow's label breaks every 14 letters or so; Mermaid's wrapping width covers boxes only.
 */
export function phoneSource(src) {
  if (!/^\s*(flowchart|graph)\b/m.test(src)) return src;
  let lines = src.replace(/^(\s*(?:flowchart|graph|direction)\s+)(?:LR|RL)\b/gm, "$1TB")
    .replace(/\|("?)([^|"]+)\1\|/g, (_, q, label) => {
      const rows = [""];
      for (const word of label.split(/\s+/)) {
        const row = rows.at(-1);
        if (row && row.length + word.length >= 14) rows.push(word);
        else rows[rows.length - 1] = row ? row + " " + word : word;
      }
      return "|" + q + rows.join("<br>") + q + "|";
    }).split("\n");
  // "A[Words] --> B", with nothing else on the line. An input is on no other line.
  const arrow = /^\s*(\w+)\[("?)([^"\[\]]+)\2\]\s+-->\s+(\w+)\s*$/;
  const uses = (id) => lines.filter((l) => new RegExp("(^|\\W)" + id + "(\\W|$)").test(l.replace(/"[^"]*"|\[[^\]]*\]/g, " "))).length;
  const into = new Map();
  for (const line of lines) {
    const m = arrow.exec(line);
    if (m && uses(m[1]) === 1) into.set(m[4], [...(into.get(m[4]) ?? []), { line, words: m[3] }]);
  }
  for (const [to, inputs] of into) {
    if (inputs.length < 3) continue;
    const at = lines.indexOf(inputs[0].line);
    lines = lines.filter((l) => !inputs.some((x) => x.line === l));
    lines.splice(at, 0, `inputs_${to}["${inputs.map((x) => "• " + x.words.trim()).join("<br>")}"] --> ${to}`);
  }
  return lines.join("\n");
}

// Runs in the browser, so it stands alone.
async function drawDiagrams(mermaid, phoneSource, { PHONE, FONT, MIN_PX }) {
  const pres = [...document.querySelectorAll("pre.mermaid")], sources = pres.map((p) => p.textContent);
  let drawing = 0, drawnAt = null, ids = 0;
  const render = async (src, flowchart) => {
    mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, theme: "base", flowchart: { curve: "basis", useMaxWidth: true, wrappingWidth: 340, ...flowchart },
      themeVariables: { fontFamily: getComputedStyle(document.body).fontFamily, fontSize: FONT + "px",
        primaryColor: "#ffffff", primaryBorderColor: "#4a5560", primaryTextColor: "#1d2a36", lineColor: "#7a8590" } });
    const { svg } = await mermaid.render("diagram" + ids++, src);
    return { svg, width: Number(/viewBox="\S+ \S+ (\S+)/.exec(svg)?.[1]) };
  };
  // Roomiest first: how wide a box's words run, then the space between boxes, between rows, and around the words.
  const tighter = [[240, 24, 40, 12], [200, 16, 36, 10], [150, 16, 36, 10], [110, 12, 32, 8], [85, 10, 32, 6], [65, 8, 30, 5]]
    .map(([wrappingWidth, nodeSpacing, rankSpacing, padding]) => ({ wrappingWidth, nodeSpacing, rankSpacing, padding, diagramPadding: 2 }));
  const draw = async () => {
    const turn = ++drawing, phone = innerWidth <= PHONE;
    drawnAt = phone ? innerWidth : "wide";
    if (phone) await document.fonts.ready;
    for (const [i, pre] of pres.entries()) {
      try {
        const reads = (d) => d.width * MIN_PX / FONT <= pre.clientWidth;
        let d = await render(sources[i]);
        if (phone && !reads(d)) {
          const src = phoneSource(sources[i]);
          for (const t of tighter) if (reads(d = await render(src, t))) break;
        }
        if (turn !== drawing) return; // the screen changed again
        pre.innerHTML = d.svg;
        // Too wide at every setting: it keeps its words at MIN_PX and scrolls inside its own box.
        if (phone && !reads(d)) Object.assign(pre.querySelector("svg").style, { width: d.width * MIN_PX / FONT + "px", maxWidth: "none" });
      } catch (e) {
        console.error(e); // the diagram's source text stays on the page
      }
    }
  };
  let wait;
  addEventListener("resize", () => {
    clearTimeout(wait);
    wait = setTimeout(() => { if (drawnAt !== (innerWidth <= PHONE ? innerWidth : "wide")) draw(); }, 200);
  });
  if (document.readyState !== "complete") await new Promise((ok) => addEventListener("load", ok, { once: true }));
  await draw();
}

/** The script a page with a diagram ends with, and the style of the listed inputs, which read left-aligned. */
export const MERMAID_SCRIPT = `<style>figure.diagram g.node[id*="-inputs_"] .nodeLabel { display: block; text-align: left; }</style>
<script type="module">
import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
(${drawDiagrams})(mermaid, ${phoneSource}, ${JSON.stringify({ PHONE, FONT, MIN_PX })});
</script>`;
