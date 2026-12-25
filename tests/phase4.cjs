const fs = require("fs"),
  ts = require("typescript"),
  vm = require("vm"),
  assert = require("node:assert/strict");
function load(file, deps = {}, extras = "") {
  const code = ts.transpileModule(
    fs.readFileSync("src/" + file, "utf8") + extras,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  const mod = {};
  vm.runInNewContext(code, {
    exports: mod,
    window: {
      addEventListener() {},
      setTimeout(f, ms) {
        if (ms === 220) return setImmediate(f);
      },
    },
    require: (n) => deps[n] || {},
    document: { addEventListener() {} },
    sessionStorage: {
      getItem() {
        return null;
      },
    },
    setInterval() {},
    crypto: require("crypto"),
    setTimeout: (f) => setImmediate(f),
    clearTimeout,
    console,
  });
  return mod;
}
const tick = () => new Promise((r) => setImmediate(r));
async function until(test) {
  for (let i = 0; i < 150; i++) {
    if (test()) return;
    await tick();
  }
  throw Error("timeout " + test);
}
async function test() {
  const model = load("model.ts");
  let dropped,
    imported,
    scans = 0;
  const dropClip = {
    id: "sample",
    path: "C:/Videos/drop.mp4",
    thumb: "fixture.jpg",
  };
  const dropStore = load("store.ts", {
    "./model": model,
    "@tauri-apps/api/window": {
      getCurrentWindow: () => ({ onResized: async () => {} }),
    },
    "@tauri-apps/api/webview": {
      getCurrentWebview: () => ({
        onDragDropEvent: async (fn) => {
          dropped = fn;
        },
      }),
    },
    "@tauri-apps/api/event": { listen: async () => {} },
    "@tauri-apps/api/core": {
      invoke: async (_, { op, a }) => {
        if (op === "init")
          return {
            prefs: { folders: [], started: false, storageAuto: true },
            clips: [],
          };
        if (op === "drop_import") {
          imported = a;
          return { files: [dropClip], folders: ["C:/Videos/games"] };
        }
        if (op === "storage") return { folder: "C:/Videos/Starframe/Exports" };
        if (op === "scan") scans++;
      },
    },
  });
  await dropStore.boot();
  await dropped({
    payload: { type: "drop", paths: [dropClip.path, "C:/Videos/games"] },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(imported[0], dropClip.path);
  assert.equal(dropStore.data().clips[0].path, dropClip.path);
  assert.equal(dropStore.data().p.folders[0], "C:/Videos/games");
  assert.equal(scans, 1);
  console.log("File and folder drop handling passed");
  const presets = load("presets.ts");
  const small = presets.examples.find((x) => x.limit === "10");
  const result = presets.plan(small, 14, 3);
  assert.equal(result.videoRate, 5046);
  assert(result.size < 10000000 && result.size > 9000000);
  assert(presets.plan(small, 2000, 2).invalid);
  const links = [
    null,
    { trusted: false, link: "https://youtu.be/wrongLink_1" },
    { trusted: true, link: "https://youtu.be/abcdefg-_12" },
  ];
  let prompts = 0,
    patches = [],
    stopped = false,
    deleted = [];
  const store = load("store.ts", {
    "./model": model,
    "@tauri-apps/plugin-dialog": { confirm: async () => ++prompts === 1 },
    "@tauri-apps/api/core": {
      invoke: async (_, { op, a }) => {
        if (op === "delete") {
          assert.equal(a.confirmed, "fixture.mp4");
          deleted.push(a.id);
          return;
        }
        if (op === "share_link") return links.shift();
        if (op === "patch") {
          patches.push(a);
          return { ...clip, ...a };
        }
        if (op === "stop_share_link") stopped = true;
      },
    },
  });
  const clip = {
    id: "target",
    path: "fixture.mp4",
    game: "Game",
    title: "Fixture",
    tags: [],
    collections: [],
  };
  store.put(clip);
  store.put({ ...clip, id: "unrelated" });
  await store.share(clip);
  await until(() => stopped);
  assert.equal(prompts, 2);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].id, "target");
  assert.equal(patches[0].link, "https://youtu.be/abcdefg-_12");
  const uploaded = model.filter(
    store.data().clips,
    "Uploaded Clips",
    model.empty,
    model.sorts[0],
  );
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].id, "target");
  console.log(
    "Simulated ShareX link, confirmation, association and Uploaded Clips passed",
  );
  for (const c of store.data().clips) await store.erase(c);
  assert.equal(store.data().clips.length, 0);
  assert.deepEqual(deleted, ["target", "unrelated"]);
  console.log(
    "Multiple clip deletion requests and index updates passed with mocked disk operations",
  );
  let busy = false,
    order = [],
    done = [],
    running = 0,
    fail = true;
  const q = load(
    "queue.tsx",
    {
      "@tauri-apps/api/event": { listen: async () => () => {} },
      "./store": {
        data: () => ({ busy }),
        pause: (x) => (busy = x.busy),
        toast() {},
        retry() {},
        put: (x) => done.push(x.id),
        call: async (op, args) => {
          assert.equal(++running, 1);
          order.push(args.name);
          await tick();
          running--;
          if (args.name === "bad" && fail) throw Error("Test failure");
          return { id: args.name, path: args.name };
        },
      },
    },
    "\nexport const inspect=()=>jobs;export function hold(b:boolean){paused=b;void run()} export {move};",
  );
  q.hold(true);
  q.enqueue(
    ["one", "bad", "two"].map((name) => ({
      op: name === "two" ? "sequence" : "export",
      args: { end: 2, name },
    })),
  );
  await tick();
  assert.equal(order.length, 0);
  q.move(q.inspect()[2], -1);
  q.hold(false);
  await until(() => q.inspect()[2].status === "Failed");
  assert.deepEqual(order, ["one", "two", "bad"]);
  assert.deepEqual(done, ["one", "two"]);
  fail = false;
  q.inspect()[2].status = "Waiting";
  q.hold(false);
  await until(() => q.inspect().every((j) => j.status === "Completed"));
  assert.deepEqual(done, ["one", "two", "bad"]);
  console.log(
    "Batch processing, pause, reordering, serial operation, failure, retry and completed results passed",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
