const fs = require("fs"),
  ts = require("typescript"),
  vm = require("vm"),
  assert = require("node:assert/strict");
const state = {
  connected: true,
  p: {
    nativeYoutube: true,
    uploadPrivacy: "public",
    descriptionTemplate: "{title} / {game}",
  },
};
const requests = [];
const store = {
  data: () => state,
  useData: () => state,
  isWatching: () => false,
  pause() {},
  put() {},
  call: async (op, req) => {
    requests.push({ op, ...req });
    return { clip: { link: "fixture" }, privacy: req.privacy };
  },
};
let slots = [],
  cursor = 0;
const hooks = {
  useState(value) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = typeof value === "function" ? value() : value;
    return [slots[i], (v) => (slots[i] = v)];
  },
  useRef: (value) => hooks.useState({ current: value })[0],
  useEffect: (f) => f(),
};
function load(name, deps) {
  const output = ts.transpileModule(fs.readFileSync("src/" + name, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const mod = {};
  vm.runInNewContext(output, {
    exports: mod,
    TextEncoder,
    require: (n) => deps[n] || {},
  });
  return mod;
}
const { Share } = load("player.tsx", {
  "./direct": load("direct.ts", {}),
  "./store": store,
  react: hooks,
  "react/jsx-runtime": require("react/jsx-runtime"),
});
function walk(node) {
  if (Array.isArray(node)) return node.flatMap(walk);
  return node?.props ? [node, ...walk(node.props.children)] : [];
}
function open(label) {
  slots = [];
  cursor = 0;
  const props = {
    c: { title: "Victory", game: "Deadlock", tags: [], id: "test" },
    close() {},
  };
  const btn = walk(Share(props)).find(
    (x) => x.type === "button" && String(x.props.children).includes(label),
  );
  assert(btn, label);
  btn.props.onClick();
  cursor = 0;
  const form = Share(props);
  slots = [];
  cursor = 0;
  const result = form.type(form.props);
  cursor = 0;
  form.type(form.props);
  return walk(result);
}
const options = open("YouTube upload options");
assert.equal(
  options.find((x) => x.type === "textarea").props.value,
  "Victory / Deadlock",
);
assert(options.some((x) => x.props.value === "public"));
assert.equal(requests.length, 0);
open("Upload unlisted");
open("Upload privately");
assert.deepEqual(
  requests.map((x) => x.privacy),
  ["unlisted", "private"],
);
assert(
  requests.every(
    (x) => x.op === "upload" && x.description === "Victory / Deadlock",
  ),
);
console.log(
  "Share buttons each sent one simulated request. Options inherited defaults without sending.",
);
