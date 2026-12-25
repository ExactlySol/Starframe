const fs = require("fs"),
  ts = require("typescript"),
  vm = require("vm"),
  assert = require("node:assert/strict");
const state = {
  connected: true,
  channels: { selected: "demo", profiles: [{ name: "Demo", id: "demo" }] },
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
  toast() {},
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
    require: (n) =>
      n.endsWith("?raw")
        ? { default: fs.readFileSync("src/" + n.slice(0, -4), "utf8") }
        : deps[n] || {},
  });
  return mod;
}
const { Share } = load("player.tsx", {
  "./uploads": { queueUpload: store.call },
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
    (x) =>
      x.op === "upload" &&
      x.channel === "demo" &&
      x.description === "Victory / Deadlock",
  ),
);
console.log(
  "Share buttons each sent one simulated request. Options inherited defaults without sending.",
);

async function channelSettings() {
  state.p.folders = [];
  state.p.provider = "YouTube";
  state.channels.profiles.push({
    id: "other",
    name: "Other channel",
    image: "https://yt3.ggpht.com/demo",
  });
  const { Settings } = load("settings.tsx", {
    "./store": {
      ...store,
      update: (v) => Object.assign(state, v),
      call: async (op, a) => {
        assert.equal(op, "select_channel");
        return { ...state.channels, selected: a.id };
      },
    },
    "./model": { sorts: [] },
    react: hooks,
    "react/jsx-runtime": require("react/jsx-runtime"),
  });
  slots = [];
  cursor = 0;
  const nodes = walk(Settings());
  assert(
    nodes.some(
      (n) =>
        n.type === "img" && n.props.src === state.channels.profiles[1].image,
    ),
  );
  assert(
    nodes.some(
      (n) =>
        Array.isArray(n.props.children) &&
        n.props.children.includes("Other channel"),
    ),
  );
  await nodes.find((n) => n.props.children === "Use channel").props.onClick();
  assert.equal(state.channels.selected, "other");
  open("Upload privately");
  assert.equal(requests.at(-1).channel, "other");
  console.log(
    "Two connected profiles, avatar, channel selector and preferred destination passed.",
  );
}
channelSettings().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

async function versionCheck() {
  let count = 0;
  const { About } = load("about.tsx", {
    react: hooks,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "./store": {
      ...store,
      call: async (op, args) => {
        assert.equal(op, "check_version");
        assert.equal(args.open, false);
        assert(!args.install);
        count++;
        return { tag: "v1.0.0", newer: false };
      },
    },
  });
  slots = [];
  cursor = 0;
  await walk(About())
    .find((x) => x.props.children === "Check for updates")
    .props.onClick();
  assert.equal(count, 1);
  console.log("Read-only version check passed");
}
setImmediate(() =>
  versionCheck().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  }),
);
