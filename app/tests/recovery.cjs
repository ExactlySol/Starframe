const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript"),
  vm = require("node:vm");
const values = new Map(),
  localStorage = {
    getItem: (k) => values.get(k),
    setItem: (k, v) => values.set(k, v),
  };
const state = { p: {}, channels: { profiles: [], selected: "A" } },
  sent = [],
  pending = [];
let cancelled = false;
const store = {
  useData: () => state,
  data: () => state,
  toast() {},
  put() {},
  call(op, a) {
    if (op === "cancel_upload") {
      cancelled = true;
      pending.shift().reject(Error("Transfer stopped"));
    }
    if (op === "upload") {
      sent.push(a);
      return new Promise((resolve, reject) =>
        pending.push({ resolve, reject }),
      );
    }
    return Promise.resolve();
  },
};
function load(file, expose) {
  const result = {};
  const js = ts.transpileModule(
    fs.readFileSync("src/" + file + ".tsx", "utf8") +
      "\nexport {" +
      expose +
      "};",
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  vm.runInNewContext(js, {
    crypto: require("node:crypto"),
    exports: result,
    localStorage,
    require: (k) =>
      k === "react"
        ? { useSyncExternalStore() {}, useState: () => [true, () => {}] }
        : k === "react/jsx-runtime"
          ? require(k)
          : k === "./store"
            ? store
            : k === "@tauri-apps/api/event"
              ? { listen: async () => () => {} }
              : {},
  });
  return result;
}
const tick = () => new Promise((r) => setImmediate(r));
(async () => {
  const u = load("uploads", "jobs,pump");
  const add = (id, channel = "A") =>
    u.queueUpload("upload", {
      id,
      channel,
      confirmed: true,
      title: id,
      privacy: "private",
    });
  await assert.rejects(add("1", "B"));
  await add("1");
  await assert.rejects(add("1"));
  await add("2");
  await tick();
  assert.equal(sent.length, 1);
  pending.shift().reject(Error("interrupted"));
  await tick();
  assert.equal(sent.length, 2);
  assert.equal(u.jobs[0].status, "Paused");
  const restored = load("uploads", "jobs,pump");
  assert(restored.jobs.every((j) => j.status === "Paused"));
  assert.equal(sent.length, 2);
  pending.shift().resolve({ clip: {} });
  await tick();
  assert.equal(u.jobs.length, 1);
  u.jobs[0].status = "Waiting";
  void u.pump();
  await tick();
  assert.equal(sent[2].job, sent[0].job);
  pending.shift().resolve({ clip: {} });
  await tick();
  assert.equal(u.jobs.length, 0);
  await add("3");
  await tick();
  function walk(n) {
    return Array.isArray(n)
      ? n.flatMap(walk)
      : n?.props
        ? [n, ...walk(n.props.children)]
        : [];
  }
  walk(u.Uploads())
    .find((x) => x.props.children === "Cancel transfer")
    .props.onClick();
  await tick();
  assert(cancelled);
  assert.equal(u.jobs[0].status, "Paused");
  values.set(
    "starframe.pendingExports",
    JSON.stringify([
      { op: "export", args: { name: "Clip" }, status: "Encoding" },
    ]),
  );
  const q = load("queue", "jobs,paused");
  assert(q.paused);
  assert.equal(q.jobs[0].status, "Waiting");
  console.log(
    "Upload routing, serialization, interrupted resume, duplicate prevention and paused export recovery passed.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
