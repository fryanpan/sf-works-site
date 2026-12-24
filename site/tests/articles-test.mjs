#!/usr/bin/env node
// Every published article can be reached from the front page.
//
//   node tests/articles-test.mjs
//
// Bryan, 2026-12-23: "the BRP article is no longer discoverable from the front page. Can we add back in a way to get to
// all articles?"
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import * as home from "../src/pages/home.mjs";
import * as articles from "../src/pages/articles.mjs";
import * as bike from "../src/pages/post-sf-bike-network.mjs";
import * as want from "../src/pages/transportation-what-people-want.mjs";
import { mdPages, listed } from "../src/md-pages.mjs";

const slash = (p) => `${p.replace(/\/$/, "")}/`;
const front = parseHTML(home.render()).document, d = parseHTML(articles.render()).document;
assert.ok(front.querySelector(`header.masthead nav a[href="${slash(articles.path)}"]`), "the front page's header links to every article");

const on = new Set([...d.querySelectorAll(".arts a")].map((a) => slash(a.getAttribute("href"))));
const W = "/transportation/safer-streets-whitepaper";
const must = [slash(bike.path), slash(want.path), ...home.CARDS.map((c) => slash(c.href)),
  ...mdPages().filter((p) => listed(p) && !p.path.startsWith(`${W}/part-`)).map((p) => slash(p.path))];
for (const p of must) assert.ok(on.has(p), `${p} is published but isn't on the articles page`);
assert.ok(articles.partOne().length >= 8, "Part 1's pages are listed");
const dates = articles.ARTICLES.map((a) => a.date);
assert.deepEqual(dates, [...dates].sort().reverse(), "newest first");
console.log("articles-test: ok");
