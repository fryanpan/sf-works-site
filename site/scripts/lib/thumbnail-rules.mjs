// When scripts/thumbnails.mjs keeps a committed thumbnail instead of failing. The deploy runs the thumbnails before
// it builds, against sf-works.org as it stands, so a figure page that this deploy is the first to publish answers 404
// there until the deploy lands. That one case keeps the committed picture: the frame is a figure page under
// /embed/figures/ on sf-works.org, the site holds that figure (data/embeds/<name>.html, which the build publishes when
// a page frames it or a gallery opens it), and the picture is already in the repo. Every other 400 or more still fails.

const FIGURE = /^https:\/\/sf-works\.org\/embed\/figures\/([\w-]+)\/?$/;

/** The figure name a frame address opens, or null. */
export const figureName = (frame) => (FIGURE.exec(frame) || [])[1] ?? null;

/** True when a 4xx for `frame` means "not deployed yet" and the committed picture stays. */
export function notYetLive(frame, status, { embeds = [], imageExists = false } = {}) {
  if (status !== 404 || !imageExists) return false;
  const name = figureName(frame);
  return name != null && embeds.includes(name);
}
