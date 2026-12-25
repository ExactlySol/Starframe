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
const source = fs.readFileSync("src/youtube.tsx", "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
  },
}).outputText;
const mod = {};
vm.runInNewContext(output, {
  exports: mod,
  require: (name) => {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return require(name);
    if (name === "./store")
      return {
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
  nodes.push({ text, type: n.type, click: n.props.onClick });
  return text;
}
function render(step) {
  cursor = 0;
  nodes = [];
  const text = visit(mod.YouTubeSetup({ close() {} }));
  assert.ok(text.includes("Step " + step + " of 7"));
  assert.equal(text.includes("Find download"), step === 7);
  assert.equal(text.includes("Choose JSON"), step === 7);
  const buttons = nodes.filter((n) => n.type === "button");
  assert.equal(
    buttons.some((n) => n.text === "Back"),
    step > 1,
  );
  assert.equal(
    buttons.some((n) => n.text === "Next"),
    step < 7,
  );
  assert.equal(buttons.length, (step > 1 ? 1 : 0) + (step === 5 ? 3 : 2));
  return buttons;
}
for (let step = 1; step <= 6; step++) {
  const buttons = render(step);
  buttons
    .find(
      (b) =>
        b.text !== "Back" && b.text !== "Next" && !b.text.trim().startsWith("Copy"),
    )
    .click();
  if (step === 5) buttons.find((b) => b.text.trim().startsWith("Copy")).click();
  buttons.find((b) => b.text === "Next").click();
}
for (let step = 7; step > 1; step--)
  render(step)
    .find((b) => b.text === "Back")
    .click();
render(1)
  .find((b) => b.text === "Next")
  .click();
slots = [];
render(1);
assert.deepEqual(
  requests.filter((x) => x[0] === "browser").map((x) => x[1]),
  [
    "projectcreate",
    "apis/library/youtube.googleapis.com",
    "auth/branding",
    "auth/audience",
    "auth/scopes",
    "apis/credentials",
  ].map((x) => "https://console.cloud.google.com/" + x),
);
assert.deepEqual(
  requests.find((x) => x[0] === "copy"),
  ["copy", "https://www.googleapis.com/auth/youtube.upload\nhttps://www.googleapis.com/auth/youtube.readonly"],
);
console.log(
  "All seven steps, Back, Next, restart, links and final-only import passed",
);


slots = [6, [], { project: "demo-project", path: "demo.json" }, "", false];
cursor = 0;
nodes = [];
visit(mod.YouTubeSetup({ close() {} }));
nodes.find(n=>n.type==="button" && n.text.includes("Check test users")).click();
nodes.find(n=>n.type==="button" && n.text.includes("Check permissions")).click();
assert.deepEqual(requests.slice(-2),[
 ["browser","https://console.cloud.google.com/auth/audience?project=demo-project"],
 ["browser","https://console.cloud.google.com/auth/scopes?project=demo-project"]
]);
console.log("Brand Account troubleshooting targets the selected client project.");
