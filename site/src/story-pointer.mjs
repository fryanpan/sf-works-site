// A pointer that acts out a click in a scroll story: it glides to a control, rings it, and the caller then applies what
// the click does. Bryan, on Part 1.7's draft story (2026-12-13): "Filter to residential streets. Show mouse click", the
// way the convenience story's step has "the mouse click Bike off" (2026-12-09). The pointer is the same arrow and ring
// as that step's (src/convenience-map/story.mjs, which draws its own inside its frame); a story on the page itself
// takes this one.
//
//   window.sfPointer.click(el) -> Promise    glide to el, ring it; resolves once the ring has played
//   window.sfPointer.hide()                  take the pointer away (a step that has moved on)
//
// It never takes the reader's clicks (pointer-events: none) and is hidden from screen readers: the step's words and
// map say what changed.
export const POINTER_CSS = `<style>
.sf-ptr { position: fixed; z-index: 30; left: 0; top: 0; width: 24px; height: 24px; opacity: 0; pointer-events: none; transition: transform 800ms cubic-bezier(.4,0,.2,1), opacity 250ms; }
.sf-ptr.on { opacity: 1; }
.sf-ptr::after { content: ""; position: absolute; left: -14px; top: -14px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid #1f5f59; opacity: 0; }
.sf-ptr.hit::after { animation: sf-ptr-hit 450ms ease-out; }
@keyframes sf-ptr-hit { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .sf-ptr { transition: opacity 250ms; } }
</style>`;

export const POINTER_JS = `<script>
window.sfPointer = window.sfPointer || (function () {
  var ptr = null, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function el() {
    if (ptr) return ptr;
    ptr = document.createElement("div"); ptr.className = "sf-ptr"; ptr.setAttribute("aria-hidden", "true");
    ptr.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 2l15 12-7 1 4 7-3 1.5-4-7-5 5z" fill="#222" stroke="#fff" stroke-width="1.5"/></svg>';
    document.body.appendChild(ptr);
    return ptr;
  }
  function to(target) { var r = target.getBoundingClientRect(); return "translate(" + Math.round(r.left + Math.min(r.width, 24) / 2) + "px," + Math.round(r.top + r.height / 2) + "px)"; }
  function click(target) {
    var p = el();
    if (!target) return Promise.resolve();
    // a pointer that isn't showing starts from the middle of the screen, not from where the last step left it
    if (!p.classList.contains("on")) { p.style.transition = "none"; p.style.transform = "translate(" + Math.round(innerWidth / 2) + "px," + Math.round(innerHeight / 2) + "px)"; void p.offsetWidth; p.style.transition = ""; }
    p.classList.add("on");
    p.style.transform = to(target);
    return wait(900).then(function () { p.classList.remove("hit"); void p.offsetWidth; p.classList.add("hit"); return wait(450); });
  }
  function hide() { if (ptr) ptr.classList.remove("on", "hit"); }
  return { click: click, hide: hide };
})();
</script>`;
