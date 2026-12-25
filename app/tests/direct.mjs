import assert from "node:assert/strict";
import { quickUpload, initialPrivacy, describe } from "../src/direct.ts";
const clip = {
  id: "sample",
  title: "My <clip>",
  tags: ["test", "x".repeat(600)],
  path: "F:/example.mp4",
};
let calls = [];
const mock = async (op, req) => {
  calls.push([op, req]);
  return { clip: { ...clip, link: "https://youtu.be/example" }, warning: "" };
};
const result = await quickUpload(clip, mock, "private");
assert.equal(result.clip.link, "https://youtu.be/example");
assert.deepEqual(calls, [
  [
    "upload",
    {
      id: "sample",
      title: "My clip",
      description: "",
      tags: ["test"],
      thumbnail: "",
      privacy: "private",
      confirmed: true,
    },
  ],
]);
await assert.rejects(quickUpload({ ...clip, offline: true }, mock, "unlisted"));
assert.equal(calls.length, 1);
assert.equal(initialPrivacy("unknown"), "private");
for (const value of ["private", "unlisted", "public"])
  assert.equal(initialPrivacy(value), value);
const templated = { ...clip, game: "Deadlock", tags: ["win", "clutch"] };
const description = describe(templated, "{title} • {game}\n{tags} {game}");
assert.equal(description, "My clip • Deadlock\nwin, clutch Deadlock");
assert.equal(describe(clip), "");
await quickUpload(templated, mock, "unlisted", description);
assert.equal(calls[1][1].privacy, "unlisted");
assert.equal(calls[1][1].description, description);
await assert.rejects(quickUpload(clip, mock, "public"));
await assert.rejects(quickUpload(clip, mock, "unlisted", "💜".repeat(1300)));
assert.equal(calls.length, 2);
console.log(
  "Quick private/unlisted requests, defaults, templates and safety guards passed",
);
