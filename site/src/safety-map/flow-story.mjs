// The site's adapter for a scroll story whose words scroll. The story itself (its panels, scrolling, Exit and CSS) is
// content/transportation/safer-streets-whitepaper/components/flow-story.mjs, which the board's <MapStory> runs too;
// this only finds the page's cards and makes the map's frame.

import { beatStops } from "./frame-story.mjs";
import { panelsOf, fadeOf, stepProgress, flowStory, FLOW_CSS } from "#flow-story";

/** The glue's script. o: { story, stage, src, title, state, ready, idle, photos } (photos: flow-story.mjs's, loaded in the background) */
export const flowStoryGlue = (o) => `<script>
(function () {
  ${[beatStops, panelsOf, fadeOf, stepProgress, flowStory].map(String).join("\n  ")}
  // In the board's sandbox the page has no origin: the map can't be framed by its address, so staging writes it into
  // the page (scripts/site-files.mjs), and messages name no origin.
  var boxed = window.origin === "null";
  document.querySelectorAll('.sm-story[data-story="${o.story}"]').forEach(function (box) {
    flowStory({
      box: box, graphic: box.querySelector(":scope > .sm-story-graphic"), slot: box.querySelector("${o.stage}"), list: box.querySelector(".sm-story-steps"), replay: box.querySelector(":scope > .sm-replay"),
      cards: [].slice.call(box.querySelectorAll(".sm-step")).map(function (s) {
        return { card: s.querySelector(".sm-step-card"), state: JSON.parse(s.getAttribute("data-state")), states: JSON.parse(s.getAttribute("data-states") || "{}") };
      }),
      stops: beatStops, messages: ${JSON.stringify({ state: o.state, ready: o.ready, idle: o.idle })}, origin: boxed ? "*" : location.origin,
      photos: ${JSON.stringify(o.photos || []).replace(/</g, "\\u003c")},
      frame: function () {
        var f = document.createElement("iframe");
        f.title = ${JSON.stringify(o.title)};
        var page = boxed && document.querySelector('script[data-frame-page="${o.story}"]');
        if (page) f.srcdoc = JSON.parse(page.textContent);
        else f.src = box.getAttribute("${o.src}");
        return f;
      },
      // Each state the map is sent, to the Open Interactive Map button (src/open-map-link.mjs).
      onState: function (st) { if (window.sfOpenMap) window.sfOpenMap(box, st); },
      // and, once the map has drawn it, the full map's address for exactly what it shows (its keys and its camera)
      onView: function (v) { if (window.sfOpenMap) window.sfOpenMap(box, null, v); },
      // The written-in map's data, which this page can read for it.
      onMessage: function (e) {
        if (!boxed || e.data.type !== "sfworks:fetch" || !e.ports[0]) return;
        fetch(e.data.url).then(function (r) { return r.arrayBuffer().then(function (b) { e.ports[0].postMessage({ status: r.status, body: b }, [b]); }); })
          .catch(function () { e.ports[0].postMessage({ status: 502, body: new ArrayBuffer(0) }); });
      },
    });
  });
})();
</script>`;

export const FLOW_STORY_CSS = `<style>${FLOW_CSS}</style>`;
