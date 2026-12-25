import assert from "node:assert/strict";
import { filter, sorts, empty, clock } from "../src/model.ts";
const clips = Array.from({ length: 10000 }, (_, i) => ({
  title: "clip " + i,
  path: "F:\\games\\test " + i + ".mp4",
  game: i % 2 ? "Deadlock" : "Overwatch",
  size: i * 1024 * 1024,
  stamp: i + 1,
  duration: i,
  tags: ["tag" + i],
  collections: ["one"],
  favorite: i === 5,
}));
const run = (f = {}, page = "Library", sort = 0) =>
  filter(clips, page, { ...empty, ...f }, sorts[sort]);
assert.equal(run({ game: "Deadlock" }).length, 5000);
assert.equal(run({ search: "TAG9999" })[0].duration, 9999);
assert.equal(run({ search: "test 32.mp4" })[0].duration, 32);
assert.equal(run({ search: "one" }).length, 10000);
assert.equal(run({ duration: "Short clips" }).length, 61);
assert.equal(run({ size: "< 100 MB" }).length, 100);
assert.equal(run({}, "Favorites")[0].duration, 5);
assert.equal(run({}, "Library", 6)[0].duration, 0);
assert.equal(clock(3661.025, true), "01:01:01.025");
console.log("Filter, sorting and time assertions passed on 10,000 records");

import { selectIds } from "../src/model.ts";
const rows = ["a", "b", "c"].map((id) => ({ id }));
if (
  selectIds(rows, [], "c", "a", true, false).join() !== "a,b,c" ||
  selectIds(rows, ["b"], "b", "b", false, true).length
)
  throw Error("selection");

assert.equal(run({ size: "≥ 5 GB" }).length, 4880);
const smart = {
  game: "Deadlock",
  favorite: true,
  tag: "TAG5",
  status: "Unuploaded",
};
assert.equal(run(smart).length, 1);
clips[5].link = "uploaded";
assert.equal(run(smart).length, 0);
clips[5].edited = true;
assert.equal(run({ ...smart, status: "Uploaded", edited: true }).length, 1);
console.log("Dynamic rule membership and combined filters passed");

const elapsed = [];
for (let i = 0; i < 30; i++) {
  const t = performance.now();
  run({ search: "clip", size: "≥ 1 GB" });
  elapsed.push(performance.now() - t);
}
elapsed.sort((a, b) => a - b);
console.log(
  "10000 clips, filter and sort median",
  elapsed[15].toFixed(2),
  "ms, p95",
  elapsed[28].toFixed(2),
  "ms",
);

import {
  originalIds,
  visibleClips,
  uploadedTitle,
  validTrim,
} from "../src/model.ts";
const one = { ...clips[1], id: "a", duration: 20 },
  two = { ...clips[2], id: "b" };
const edit = { id: "x", edited: true, parentId: "a", parentIds: ["a", "b"] };
const all = [one, two, edit, clips[3]];
assert.deepEqual(originalIds(edit), ["a", "b"]);
assert.deepEqual(visibleClips(all, true), [edit, clips[3]]);
assert.equal(visibleClips(all, false), all);
assert.equal(visibleClips([one, { ...edit, offline: true }], true).length, 2);
assert.equal(uploadedTitle(uploadedTitle("Clip")), "Clip [Uploaded]");
assert(validTrim(one, [1, 17]));
for (const bad of [null, {}, [-1, 2], [3, 2], [0, 22], [1, NaN]])
  assert(!validTrim(one, bad));
assert.equal(
  filter([one], "Library", { ...empty, search: "Alias" }, sorts[0], {
    [one.game]: "Alias",
  }).length,
  1,
);
console.log(
  "Source visibility, multi-source menus, upload names, recovery bounds and game search passed.",
);
