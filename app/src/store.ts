import { uploadedTitle } from "./model";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useSyncExternalStore } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { open, confirm } from "@tauri-apps/plugin-dialog";
import { Clip, Pref, defaults } from "./model";
export const call = <T = any>(op: string, a: any = {}) =>
  invoke<T>("call", { op, a });
export const pick = async (kind: string) =>
  await open(
    kind === "folder"
      ? { directory: true }
      : {
          filters: [
            {
              name: kind,
              extensions:
                kind === "Audio"
                  ? ["mp3", "wav", "ogg", "flac", "aac", "m4a"]
                  : kind === "Image"
                    ? ["png", "jpg", "jpeg", "webp"]
                    : [kind],
            },
          ],
        },
  );
export const ask = (text: string) =>
  confirm(text, { title: "Starframe", kind: "warning" });
let state = {
  p: defaults,
  clips: [] as Clip[],
  ready: false,
  failure: "",
  recoverable: false,
  channels: {
    legacy: false,
    profiles: [] as { id: string; name: string; image: string }[],
    selected: "",
  },
  connected: false,
  scanning: false,
  message: "",
  playing: false,
  min: false,
  busy: false,
};
export const data = () => state;
const subs = new Set<() => void>();
export function update(x: Partial<typeof state>) {
  state = { ...state, ...x };
  subs.forEach((fn) => fn());
}
export function useData() {
  return useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => {
      subs.delete(fn);
    };
  }, data);
}
let messageTimer: number;
export function toast(x: unknown) {
  update({ message: String(x) });
  clearTimeout(messageTimer);
  messageTimer = window.setTimeout(() => update({ message: "" }), 6000);
}
window.addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  toast(e.reason);
});
let saves = Promise.resolve();
let restoring = false;
export async function recover(op: string, path: string) {
  if (restoring || state.busy || state.scanning)
    throw Error("Wait for the current task to finish.");
  restoring = op === "restore" || op === "rescue";
  try {
    await saves;
    const result = await call(op, {
      path,
      preferences: op === "settings_export" ? state.p : undefined,
    });
    if (restoring) {
      sessionStorage.setItem("restored", result);
      location.reload();
    } else if (op === "settings_import") {
      await pref(result);
      scan();
      toast("Settings imported. Restart to apply hardware changes.");
    } else toast("Saved " + result);
  } catch (e) {
    restoring = false;
    throw e;
  }
}
export function pref(p: Partial<Pref>, strict = false) {
  if (restoring) return saves;
  const next = { ...state.p, ...p };
  if (!next.nativeYoutube && next.provider === "YouTube")
    next.provider = "ShareX";
  update({ p: next });
  if (p.cacheMB !== undefined || p.cache !== undefined) scheduleCleanup();
  if (p.low === false || p.pause === false) setTimeout(pump, 0);
  const pending = saves.then(() => call<void>("save", next));
  saves = pending.catch(toast);
  return strict ? pending : saves;
}
const index = new Map<string, Clip>();
let timer = 0;
function flush() {
  clearTimeout(timer);
  timer = 0;
  update({ clips: Array.from(index.values()) });
}
export function put(c: Clip, now = true) {
  index.set(c.id, c);
  if (now) flush();
  else if (!timer) timer = window.setTimeout(flush, 220);
}
export async function patch(c: Clip, x: Partial<Clip>) {
  put(await call("patch", { id: c.id, ...x }));
}
export async function forgetClip(c: Clip) {
  if (
    !(await ask(
      "Remove this video from Starframe? The file stays on disk. Its tags and draft links will be lost. Automatic scans will skip this path until you import the file again.\n\n" +
        c.path,
    ))
  )
    return;
  await saves;
  const ids = await call<string[]>("forget_clip", { id: c.id, path: c.path });
  if (!ids.includes(c.id))
    return toast("Video changed. Refresh and try again.");
  index.delete(c.id);
  queue.delete(c.id);
  failed.delete(c.id);
  flush();
  toast("Removed from Starframe. No file deleted.");
}
export async function forgetMissing(clips: Clip[]) {
  if (!clips.length) return;
  if (
    !(await ask(
      "Remove missing entries from the library? Existing files are skipped. Reconnect external drives first to keep their metadata. Removed entries lose their tags and links to drafts.\n\n" +
        clips
          .slice(0, 6)
          .map((c) => c.path)
          .join("\n") +
        (clips.length > 6 ? "\n… and " + (clips.length - 6) + " more" : ""),
    ))
  )
    return;
  const removed = await call<string[]>(
    "forget_missing",
    clips.map(({ id, path }) => ({ id, path })),
  );
  for (const id of removed) {
    index.delete(id);
    queue.delete(id);
    failed.delete(id);
  }
  flush();
  toast("Removed " + removed.length + " missing entries. No files deleted.");
}
export async function removeCategory(name: string) {
  if (
    !(await ask(
      "Delete the game category “" +
        name +
        "”? Its clips will move to Uncategorized. Files and favorites stay in place.",
    ))
  )
    return false;
  await saves;
  const result = await call<Pref>("remove_category", { name });
  const { games, pins, aliases, icons, art } = result;
  for (const c of index.values())
    if (c.game === name) index.set(c.id, { ...c, game: "Uncategorized" });
  flush();
  await pref(
    {
      games: games || [],
      pins: pins || [],
      aliases,
      icons: icons || {},
      art: art || {},
    },
    true,
  );
  return true;
}
export async function remove(c: Clip) {
  if (c.offline) return forgetMissing([c]);
  if (
    await ask(
      "Delete this video file from disk? Windows may permanently delete files from external drives.\n\n" +
        c.path,
    )
  ) {
    await erase(c);
  }
}
export async function erase(c: Clip) {
  await call("delete", { id: c.id, confirmed: c.path });
  index.delete(c.id);
  flush();
}
let watching = false,
  stopping = false;
export async function share(c: Clip) {
  if (watching)
    return toast(
      "Already waiting for a ShareX link. Finish or stop that upload check first.",
    );
  await call("test", { path: state.p.sharex });
  if (
    await ask(
      "Upload this file using your configured ShareX destination?\n\n" + c.path,
    )
  ) {
    if (watching) return;
    watching = true;
    stopping = false;
    try {
      await call("share", { id: c.id, confirmed: true });
    } catch (e) {
      watching = false;
      throw e;
    }
    toast("Waiting for a new YouTube link from ShareX for up to 30 minutes.");
    void watchShare(c);
  }
}
export function stopShare() {
  stopping = true;
  toast("Stopped checking for a ShareX link.");
}
export function isWatching() {
  return watching;
}
async function watchShare(c: Clip) {
  const end = Date.now() + 1800000;
  try {
    while (!stopping && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      if (stopping) return;
      const hit = await call<{ link: string; trusted: boolean } | null>(
        "share_link",
        { id: c.id },
      );
      if (stopping || !hit) continue;
      const current = index.get(c.id);
      if (!current) return;
      if (
        (!hit.trusted || current.link) &&
        !(await ask(
          "Attach this YouTube link to " +
            current.title +
            "?\n" +
            hit.link +
            (current.link ? "\nThis replaces the existing link." : ""),
        ))
      )
        continue;
      if (stopping) return;
      const title = uploadedTitle(current.title);
      await patch(current, { link: hit.link, title });
      toast("Saved YouTube link to " + title + " in Uploaded Clips.");
      return;
    }
  } catch {
    toast("ShareX link check ended. No new link saved.");
  } finally {
    try {
      await call("stop_share_link", { id: c.id });
    } finally {
      watching = false;
    }
  }
}
export const copy = async (text: string) => {
  await navigator.clipboard.writeText(text);
  toast("Copied to clipboard");
};
export const asset = (c: Clip, poster = false) =>
  call<string>("asset", { id: c.id, poster }).then((path) =>
    poster ? convertFileSrc(path) + "?v=" + c.rev : path,
  );
let pending = false;
export async function scan() {
  if (restoring) return;
  if (state.scanning || state.min) {
    pending = true;
    return;
  }
  pending = false;
  update({ scanning: true });
  try {
    await saves;
    failed.clear();
    const skipped = await call("scan");
    if (skipped)
      toast(
        skipped + " inaccessible folders or files. Cached entries retained.",
      );
  } finally {
    update({ scanning: false });
    pump();
    if (pending) setTimeout(scan, 500);
  }
}
export async function addFolders() {
  const paths = await open({
    directory: true,
    multiple: true,
  });
  if (paths?.length) {
    const storage =
      state.p.storageAuto && !state.p.folders.length
        ? await call("storage", { path: paths[0] })
        : {};
    await pref({
      ...storage,
      storageAuto: false,
      folders: Array.from(new Set([...state.p.folders, ...paths])),
      started: true,
    });
    scan();
  }
}
let running = 0,
  queue = new Set<string>(),
  visible = new Set<string>(),
  active = new Set<string>(),
  failed = new Set<string>();
export function priority(id: string) {
  visible.add(id);
  queue.add(id);
  pump();
  return () => {
    visible.delete(id);
  };
}
export function retry() {
  failed.clear();
  for (const c of index.values()) if (!c.thumb && !c.offline) queue.add(c.id);
  pump();
}
let cleanupTimer = 0;
function scheduleCleanup() {
  clearTimeout(cleanupTimer);
  cleanupTimer = window.setTimeout(async () => {
    if (state.busy || state.playing || running || restoring) {
      scheduleCleanup();
      return;
    }
    await saves;
    await call("maintain_cache").catch(() => {});
  }, 3000);
}
function pump() {
  const { p, min, playing, busy } = state;
  if (min || busy || (playing && (p.pause || p.low))) return;
  while (running < (p.low ? 1 : p.parallel)) {
    const id =
      [...visible].find((x) => queue.has(x)) || queue.values().next().value;
    if (!id || (p.low && !visible.has(id))) return;
    queue.delete(id);
    const c = index.get(id);
    if (
      !c ||
      c.offline ||
      c.thumb ||
      c.error ||
      active.has(id) ||
      failed.has(id)
    )
      continue;
    active.add(id);
    running++;
    call<Clip>("thumb", { id })
      .then((c) => {
        if (index.has(id)) put(c, false);
      })
      .catch((e) => {
        if (!failed.size)
          toast("Thumbnail unavailable. Check cache location. " + e);
        failed.add(id);
      })
      .finally(() => {
        active.delete(id);
        running--;
        scheduleCleanup();
        setTimeout(pump, p.low ? 500 : 80);
      });
  }
}
export function pause(x: Partial<typeof state>) {
  update(x);
  pump();
}
export async function boot() {
  const win = getCurrentWindow();
  let debounce = 0,
    resize = 0;
  await listen<Clip[]>("batch", (e) => {
    for (const c of e.payload) {
      put(c, false);
      if (!c.thumb && !c.offline) queue.add(c.id);
    }
    setTimeout(pump, 250);
  });
  await listen("changed", () => {
    clearTimeout(debounce);
    debounce = window.setTimeout(scan, 1800);
  });
  const init = await call("init");
  if (init.failure) {
    update({ failure: init.failure, recoverable: init.recoverable });
    return;
  }
  const p = {
    ...defaults,
    ...init.prefs,
    editorKeys: { ...defaults.editorKeys, ...init.prefs.editorKeys },
  };
  const safety = sessionStorage.getItem("restored");
  if (safety) {
    sessionStorage.removeItem("restored");
    toast("Library restored. Previous library saved to " + safety);
  }
  if (!init.prefs.theme && p.accent.toLowerCase() === "#7e9dc4")
    p.accent = defaults.accent;
  delete p.startup;
  if (!p.sharex && init.sharex) p.sharex = init.sharex;
  for (const c of init.clips) index.set(c.id, c);
  update({
    ready: true,
    p,
    channels: init.channels ?? state.channels,
    connected: !!init.channels?.selected,
    clips: [...index.values()],
  });
  if (p.checkUpdates && !p.offlineMode) {
    const last = Number(localStorage.getItem("lastUpdateCheck") || 0);
    if (Date.now() - last > 86400000)
      call("check_version", { install: p.autoInstall })
        .then((r) => {
          localStorage.setItem("lastUpdateCheck", String(Date.now()));
          if (r.started)
            toast("Verified installer opened. Review the license to continue.");
          else if (r.newer)
            toast(
              "Starframe " + r.tag + " available. Open Settings to review.",
            );
        })
        .catch(() => {
          if (p.autoInstall)
            toast(
              "Could not verify a new installer. Check Settings for updates.",
            );
        });
  }
  if (p.remember && p.width && p.height)
    await win.setSize(
      new LogicalSize(
        Math.min(screen.availWidth, p.width),
        Math.min(screen.availHeight - 45, p.height),
      ),
    );
  await win.onResized(async () => {
    const min = await win.isMinimized();
    pause({ min });
    if (!min && pending) scan();
    clearTimeout(resize);
    if (!min && state.p.remember)
      resize = window.setTimeout(
        () => pref({ width: innerWidth, height: innerHeight }),
        600,
      );
  });
  let previous = "";
  document.addEventListener("visibilitychange", () => {
    pause({ min: document.hidden });
    if (!document.hidden && pending) scan();
  });
  setInterval(async () => {
    if (state.min) return;
    const roots = Array.from(
      new Set([
        ...state.p.folders,
        ...state.clips.map((c) => c.path.slice(0, 3)),
      ]),
    );
    const key = JSON.stringify(await call("drives", roots));
    if (previous && previous !== key) {
      retry();
      scan();
    }
    previous = key;
  }, 15000);
  await getCurrentWebview().onDragDropEvent(async ({ payload }) => {
    if (payload.type !== "drop" || restoring) return;
    const { folders, files } = await call<{ folders: string[]; files: Clip[] }>(
      "drop_import",
      payload.paths,
    );
    if (!folders.length && !files.length)
      return toast("Drop a supported video or folder.");
    const first = folders[0] || files[0].path.replace(/[\\/][^\\/]+$/, "");
    const storage = state.p.storageAuto
      ? await call("storage", { path: first })
      : {};
    await pref({
      ...storage,
      storageAuto: false,
      started: true,
      folders: [...new Set([...state.p.folders, ...folders])],
    });
    files.forEach((c) => {
      put(c, false);
      queue.add(c.id);
    });
    await scan();
    retry();
    toast(
      "Imported " +
        files.length +
        " videos and " +
        folders.length +
        " folders by reference.",
    );
  });
  if (p.started) {
    scheduleCleanup();
    scan();
    setTimeout(retry, 800);
  }
}
