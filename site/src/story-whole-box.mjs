// When a scroll story's step takes over the map: once its whole words box is on screen, not when the box first shows.
//
// Bryan, 2026-12-12: "[1] on a text box is a timing point when the whole text box is visible on the bottom of screen,
// not when it starts", and again on Part 1.8: "Please update all stories so that the keyframe visually on the story
// transitions as the text box at that key frame is fully visible, not when it first starts being visible".
//
// The stories whose words scroll over their map (flow-story.mjs) run this rule themselves. This is the same rule for
// the stories whose step cards sit in tall steps beside a sticky map (the inline Street Safety story, the Muni story,
// the side-street traffic story), which used Scrollama's "step's top crosses 55% of the screen" trigger.
//
// sfWholeStep(steps, go) calls go(i) with the last step whose card (".sm-step-card") is wholly on screen, its foot at
// or above the screen's foot; a card taller than the screen counts once its top reaches the screen's top. Scrolling
// back up, the step before takes over as soon as this one's card drops below the foot. Before the first card is whole
// it calls nothing, so the story keeps its opening state.
export const WHOLE_BOX_JS = `<script>
window.sfWholeStep = window.sfWholeStep || function (steps, go) {
  var card = function (s) { return s.querySelector(".sm-step-card") || s; }, raf = 0, last = -1;
  function at() {
    var H = window.innerHeight, k = -1;
    for (var i = 0; i < steps.length; i++) { var r = card(steps[i]).getBoundingClientRect(); if (r.height && (r.bottom <= H + 1 || r.top <= 0)) k = i; }
    return k;
  }
  function tick() { raf = 0; var k = at(); if (k >= 0 && k !== last) { last = k; go(k); } }
  var soon = function () { if (!raf) raf = requestAnimationFrame(tick); };
  window.addEventListener("scroll", soon, { passive: true });
  window.addEventListener("resize", soon);
  tick();
  return { at: at, sync: function (i) { last = i; } };
};
</script>`;
