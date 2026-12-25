/// <reference types="vite/client" />
import { About } from "./about";
import { Dashboard } from "./libraryTools";
import { Themes, Layout } from "./custom";
import { YouTubeSetup } from "./youtube";
import { useState, useEffect } from "react";
import { FolderPlus, RefreshCw, X } from "lucide-react";
import {
  useData,
  pick,
  recover,
  pref,
  scan,
  addFolders,
  ask,
  call,
  toast,
  update,
  retry,
  put,
} from "./store";
import { Pref, sorts, Clip } from "./model";
import { Select, Browse, Range } from "./ui";
export const formats = ["mp4", "mkv", "webm"],
  resolutions = ["Original", "1440", "1080", "720"],
  qualities = ["Original", "High", "Balanced", "Compact", "Lossless"],
  encoders = ["libx264", "h264_nvenc", "h264_qsv", "h264_amf"];
function Startup() {
  const [enabled, set] = useState<boolean | null>(null);
  const [working, wait] = useState(false);
  useEffect(() => {
    const refresh = () =>
      call<boolean>("startup")
        .then(set)
        .catch((e) => {
          set(null);
          toast(e);
        });
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  return (
    <label className="setting">
      Launch at Windows startup
      {enabled === null ? (
        "Checking Windows…"
      ) : (
        <input
          type="checkbox"
          checked={enabled}
          disabled={working}
          onChange={async () => {
            wait(true);
            try {
              set(await call("startup", { enabled: !enabled }));
            } catch (e) {
              toast(e);
              set(await call("startup"));
            } finally {
              wait(false);
            }
          }}
        />
      )}
    </label>
  );
}
function Backups() {
  const [working, set] = useState(false);
  const { busy, scanning } = useData();
  async function execute(op: string) {
    set(true);
    try {
      const path = await pick(
        op === "restore"
          ? "sqlite"
          : op === "settings_import"
            ? "json"
            : "folder",
      );
      if (!path) return;
      if (
        op === "restore" &&
        !(await ask(
          "Replace the library and settings with this trusted Starframe backup? A safety copy will be saved first. The library will reload. Original videos stay in place.\n\n" +
            path,
        ))
      )
        return;
      if (
        op === "settings_import" &&
        !(await ask(
          "Apply appearance, playback, export, performance and sharing preferences from this file?",
        ))
      )
        return;
      await recover(op, path);
    } finally {
      set(false);
    }
  }
  return (
    <div className="panel">
      <h2>Backup & recovery</h2>
      <p>
        Library backups include clip details, collections, settings and file
        paths. Keep your original videos and cache separately.
      </p>
      <div className="row">
        {[
          ["backup", "Back up library"],
          ["restore", "Restore library"],
        ].map(([op, label]) => (
          <button
            key={op}
            disabled={working || busy || scanning}
            onClick={() => execute(op)}
          >
            {label}
          </button>
        ))}
      </div>
      <p>
        Portable settings exclude accounts, paths and Windows startup. Automatic
        backups are in %LOCALAPPDATA%\\local.starframe.desktop\\backups.
      </p>
      <div className="row">
        {[
          ["settings_export", "Export settings"],
          ["settings_import", "Import settings"],
        ].map(([op, label]) => (
          <button
            key={op}
            disabled={working || busy || scanning}
            onClick={() => execute(op)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
export function Settings() {
  const { p, clips, connected } = useData(),
    [connecting, set] = useState(false);
  const change = async (k: keyof Pref, v: any) => {
    await pref({
      [k]: v,
      ...(["folder", "cache"].includes(k) ? { storageAuto: false } : {}),
    });
    if (k === "auto" || k === "recursive") scan();
    if (k === "cache") {
      for (const c of clips) put({ ...c, thumb: "" }, false);
      setTimeout(retry, 300);
    }
  };
  function field(
    k: keyof Pref,
    label: string,
    options?: string[],
    range?: number[],
  ) {
    const value = p[k],
      set = (v: any) => change(k, v);
    return (
      <div className="setting" key={k}>
        <span>{label}</span>
        {options ? (
          <Select value={String(value)} options={options} set={set} />
        ) : typeof value === "boolean" ? (
          <input type="checkbox" checked={value} onChange={() => set(!value)} />
        ) : typeof value === "number" && range ? (
          <div className="row">
            {+value.toFixed(2)}
            <Range
              title={label}
              value={value}
              min={range[0]}
              max={range[1]}
              step={range[2]}
              set={set}
            />
          </div>
        ) : k === "accent" ? (
          <input
            type="color"
            value={String(value)}
            onChange={(e) => set(e.target.value)}
          />
        ) : (
          <Browse
            value={String(value)}
            set={set}
            kind={k === "sharex" ? "exe" : "folder"}
          />
        )}
      </div>
    );
  }
  return (
    <section className="settings scroll">
      <div className="panel">
        <h2>General</h2>
        <Startup />
        {field("offlineMode", "Offline mode")}
        {field("remember", "Remember window size")}
        {field("view", "Default view", ["Grid", "List"])}
        {field("sort", "Default sort", sorts)}
        <div className="setting">
          Confirm before deleting <span>Always on</span>
        </div>
      </div>
      <div className="panel">
        <h2>Library</h2>
        {p.folders.map((path) => (
          <div key={path} className="setting">
            {path}
            <button
              title="Stop watching"
              onClick={async () => {
                await pref({ folders: p.folders.filter((x) => x !== path) });
                scan();
              }}
            >
              <X />
            </button>
          </div>
        ))}
        <p>
          Removing a folder stops updates. Indexed clips and original files stay
          in place.
        </p>
        <div className="row">
          <button onClick={addFolders} className="soft">
            <FolderPlus /> Add folders
          </button>
          <button onClick={scan}>
            <RefreshCw /> Refresh
          </button>
        </div>
        {field("recursive", "Include subfolders")}
        {field("auto", "Watch for changes")}
        <Dashboard />
        {field("cacheMB", "Thumbnail limit (MB)", undefined, [64, 4096, 64])}
        <small>
          Oldest cached thumbnails are cleared first. Starframe also removes
          stale temporary previews from its cache after 24 hours.
        </small>
        {field("cache", "Thumbnail cache")}
        <button
          onClick={async () => {
            if (
              await ask(
                "Clear cached Starframe thumbnails and regenerate them?",
              )
            ) {
              await call("clear");
              clips.forEach((c: Clip) => put({ ...c, thumb: "" }, false));
              setTimeout(retry, 300);
            }
          }}
        >
          Clear thumbnail cache
        </button>
      </div>
      <div className="panel">
        <h2>Appearance</h2>
        {field("size", "Card width", undefined, [245, 500, 5])}
        {field("compact", "Compact layout")}
        {field("collapsed", "Icon-only sidebar")}
        {field("checks", "Selection checkboxes")}
        {field("animations", "Subtle transitions")}
      </div>
      <div className="panel">
        <h2>Video playback</h2>
        {field("hardware", "WebView2 hardware acceleration (restart required)")}
        {field("autoplay", "Play on open")}
        {field("rememberPosition", "Remember playback position")}
        {field("hoverPreview", "Muted thumbnail previews")}
        <small>Hover previews pause in Low Resource Mode.</small>
        {field("speed", "Speed", undefined, [0.25, 2, 0.25])}
        {field("volume", "Volume", undefined, [0, 1, 0.05])}
      </div>
      <div className="panel">
        <h2>Exporting</h2>
        {field("folder", "Destination")}
        {field("format", "Format", formats)}
        {field("resolution", "Resolution", resolutions)}
        {field("quality", "Quality", qualities)}
        {field("encoder", "H.264 encoder", encoders)}
        <p>
          Original uses stream copy when possible. Precise edits use
          high-quality encoding. Hardware encoders require matching drivers.
        </p>
      </div>
      <div className="panel">
        <h2>Sharing & integrations</h2>
        {field(
          "provider",
          "Preferred provider",
          p.nativeYoutube
            ? ["Ask every time", "ShareX", "YouTube"]
            : ["ShareX", "Ask every time"],
        )}
        {field("nativeYoutube", "Enable native YouTube")}
        {p.offlineMode && (
          <p>Offline mode pauses sharing and new artwork downloads.</p>
        )}
        {field("steam", "Get icons for recognized Steam games")}
        {field("sharex", "ShareX executable")}
        <button
          onClick={async () =>
            toast("Found " + (await call("test", { path: p.sharex })))
          }
        >
          Test ShareX path
        </button>
        {p.nativeYoutube && (
          <>
            <h2>YouTube</h2>
            {field("uploadPrivacy", "Default upload privacy", [
              "private",
              "unlisted",
              "public",
            ])}
            <small>
              This default applies to YouTube upload options. Quick uploads use
              the visibility shown on each button.
            </small>
            <label>
              Automatic description template
              <textarea
                style={{ width: "100%" }}
                aria-label="Automatic description template"
                rows={4}
                placeholder="My {game} clip · {title}"
                maxLength={5000}
                value={p.descriptionTemplate}
                onChange={(e) => pref({ descriptionTemplate: e.target.value })}
              />
            </label>
            <small>
              Use {"{title}"}, {"{game}"} and {"{tags}"} in any order. This text
              goes on every YouTube upload, including quick uploads. Leave blank
              for no description.
            </small>
            <p>
              {connected
                ? "Connected. Choose Share on a clip to upload it."
                : "Connect once, then choose Share on a clip. No browser needed for uploads."}
            </p>
            <button
              className="soft"
              onClick={async () => {
                if (!connected) {
                  if (p.offlineMode)
                    return toast("Turn off offline mode to connect.");
                  set(true);
                  return;
                }
                if (await ask("Remove the YouTube connection from this PC?")) {
                  await call("disconnect");
                  update({ connected: false });
                }
              }}
            >
              {connected ? "Disconnect YouTube" : "Connect YouTube"}
            </button>
            {connecting && <YouTubeSetup close={() => set(false)} />}
          </>
        )}
      </div>
      <div className="panel">
        <h2>Performance</h2>
        {field("low", "Low Resource Mode")}
        {field("parallel", "Concurrent thumbnail jobs", undefined, [1, 3, 1])}
        {field("threads", "FFmpeg threads per job", undefined, [1, 8, 1])}
        {field("pause", "Pause thumbnail queue during playback")}
        <p>
          Low Resource Mode disables transitions and processes only visible
          thumbnails, one at a time.
        </p>
      </div>
      <Themes />
      <Layout />
      <Backups />
      <About />
    </section>
  );
}
