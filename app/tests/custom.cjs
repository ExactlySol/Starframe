// Render the real setup component with local hook state and no browser side effects.
const ts = require("typescript"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
let slots = [],
  cursor = 0,
  nodes = [],
  requests = [];
const hooks = {
  useState(initial) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = initial;
    return [slots[i], (x) => (slots[i] = x)];
  },
};
const source = fs.readFileSync("src/custom.tsx", "utf8");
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
  require: (name) => {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "./store")
      return {
        useData: () => ({ p }),
        pref: (x) => Object.assign(p, x),
        ask: async () => true,
        call: (op, args) => requests.push([op, args.url]),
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

function render(key = "Themes") {
  cursor = 0;
  nodes = [];
  visit(mod[key]());
}
function click(text) {
  nodes.find((x) => x.text === text && x.type === "button").click();
}
function type(value) {
  nodes
    .find((x) => x.placeholder?.includes("name"))
    .onChange({ target: { value } });
}
(async () => {
  render();
  assert.equal(mod.themeStyle(p)["--background"], "#090B14");
  for (const theme of [
    "Aurora",
    "Solar Flare",
    "Rose Quartz",
    "Deep Ocean",
    "Ember",
    "Moonstone",
  ]) {
    nodes.find((x) => x.options).set(theme);
    assert.equal(p.theme, theme);
    assert.equal(Object.keys(mod.themeStyle(p)).length, 8);
    assert.notEqual(mod.themeStyle(p)["--background"], "#090B14");
    render();
  }
  nodes.find((x) => x.options).set("Starlight Blue & Charcoal");
  assert.equal(mod.themeStyle(p)["--sidebar"], "#13151A");
  render();
  nodes
    .find((x) => x.input === "color")
    .onChange({ target: { value: "#123456" } });
  type("Test");
  render();
  click("Save as new");
  render();
  assert.equal(mod.themeStyle(p)["--background"], "#123456");
  type("Other");
  render();
  click("Rename");
  render();
  assert.equal(p.theme, "Other");
  await nodes.find((x) => x.text === "Delete" && x.type === "button").click();
  assert.equal(p.themes.length, 0);
  render("Layout");
  type("Main");
  render("Layout");
  click("Add section");
  render("Layout");
  assert.equal(p.layout[0], "#Main");
  click("↓");
  render("Layout");
  assert.equal(p.layout[1], "#Main");
  nodes.find((x) => x.title === "Visible").onChange();
  assert.equal(p.hidden[0], "Library");
  nodes
    .find((x) => x.title === "Custom icon")
    .onChange({ target: { value: "★" } });
  assert.equal(p.symbols.Library, "★");
  click("Reset sidebar layout");
  assert.equal(p.layout.length, 0);
  assert.equal(mod.move(mod.flip(["A"], "B"), 1, 0)[0], "B");
  console.log("Theme and sidebar interactions passed");
})();
