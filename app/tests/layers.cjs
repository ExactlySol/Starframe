// Render the sequence layer inspector with local hook state and no browser side effects.
const ts = require("typescript"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
let slots = [],
  cursor = 0,
  nodes = [],
  requests = [];
const hooks = {
  useRef: (current) => ({ current }),
  useEffect: () => {},
  useState(initial) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = initial;
    return [slots[i], (x) => (slots[i] = x)];
  },
};
const source = fs.readFileSync("src/layers.tsx", "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const mod = {},
  p = {
    theme: "Cosmic Midnight",
    themes: [],
    palette: {},
    accent: "#8B5CF6",
    layout: [],
    hidden: [],
    symbols: {},
    pins: [],
    folded: [],
  };
vm.runInNewContext(output, {
  exports: mod,
  crypto: require("crypto"),
  require: (name) => {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "./store")
      return {
        useData: () => ({ p, clips: [] }),
        data: () => ({ p }),
        pref: (x) => Object.assign(p, x),
        ask: async () => true,
        pick: async () => "/music.wav",
        call: async () => ({
          name: "effect",
          id: "xyz",
          path: "/music.wav",
          category: "",
          duration: 3,
        }),
        copy: (value) => requests.push(["copy", value]),
      };
    return new Proxy({}, { get: (_, k) => String(k) });
  },
});
function visit(n) {
  if (Array.isArray(n)) return n.map(visit).join("");
  if (n == null || typeof n === "boolean") return "";
  if (!n.props) return String(n);
  const text = visit(n.props.children);
  nodes.push({
    ...n.props,
    input: n.props.type,
    text,
    type: n.type,
    click: n.props.onClick,
  });
  return text;
}

let d = { parts: [{ id: "A", start: 0, end: 6 }], shape: "Custom", ratio: 2 },
  s;
p.sounds = [];
function render() {
  cursor = 0;
  nodes = [];
  s = mod.useStudio(
    d,
    (patch) => Object.assign(d, patch),
    0,
    1,
    6,
    () => {},
  );
  visit(mod.Tools({ s }));
}
async function click(text) {
  await nodes.find((n) => n.text === text && n.type === "button").click();
  render();
}
function field(k, value) {
  nodes
    .find((n) => n["aria-label"] === k)
    .onChange({ target: { value: String(value) } });
  render();
}
(async () => {
  assert.equal(mod.dimensions(d).join(), "1920,960");
  render();
  await click("Crop");
  nodes.find((n) => n.options).set("9:16");
  render();
  assert.ok(s.crop.w < 0.4);
  await click("Layers");
  await click("＋ Text");
  field("Font size", 88);
  field("Duration (s)", 2);
  field("Start (s)", 1.5);
  assert.equal(s.layer.size, 88);
  assert.equal(s.layer.length, 2);
  assert.equal(s.layer.start, 1.5);
  for (const input of nodes.filter((n) => n.input === "checkbox"))
    input.onChange();
  render();
  s.update({
    outline: true,
    shadow: true,
    font: "Georgia",
    color: "#123456",
    x: 0.4,
  });
  render();
  assert.equal(s.layer.font, "Georgia");
  assert.equal(s.layer.color, "#123456");
  assert.ok(s.layer.outline && s.layer.shadow);
  await click("＋ Image");
  field("Opacity (%)", 45);
  field("Width (%)", 60);
  assert.equal(s.layer.opacity, 0.45);
  assert.equal(s.layer.width, 0.6);
  await click("＋ Audio");
  field("Trim from (s)", 1);
  field("Volume (%)", 50);
  await click("Mute");
  await click("Solo");
  await click("Disable");
  assert.equal(s.layer.offset, 1);
  assert.equal(s.layer.length, 2);
  assert.equal(s.layer.gain, 0.5);
  assert.ok(s.layer.solo && s.layer.mute && !s.layer.enabled);
  await click("SFX");
  await click("Import sound effect");
  nodes
    .find((x) => x.placeholder === "Category")
    .onChange({ target: { value: "hits" } });
  render();
  nodes.find((x) => x.title === "Favorite sound").click();
  render();
  assert.ok(p.sounds[0].favorite && p.sounds[0].category === "hits");
  await click("＋ Add");
  assert.equal(s.layer.source, "xyz");
  d = { parts: [{ id: "B", start: 0, end: 6 }], shape: "Vertical" };
  slots = [];
  render();
  await click("SFX");
  await click("＋ Add");
  assert.equal(s.layer.path, "/music.wav");
  assert.equal(s.layer.source, "xyz");
  assert.equal(d.layers.length, 1);
  assert.equal(d.parts[0].id, "B");
  console.log("Layer controls, crop, audio and SFX passed");
})();
