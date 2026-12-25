import { call, useData, pref } from "./store";
import license from "../../LICENSE.md?raw";
import { useState } from "react";
import { Modal } from "./ui";
import changes from "../../docs/CHANGELOG.md?raw";
import terms from "../../docs/TERMS.md?raw";
import privacy from "../../docs/PRIVACY.md?raw";
import notices from "../../docs/NOTICE.md?raw";
const [releaseTitle, ...releaseItems] = changes
  .split(/^# /m)[1]
  .trim()
  .split(/\r?\n/)
  .filter(Boolean);
const seenRelease = "starframe.releaseSeen";
export function WhatsNew() {
  const [show, setShow] = useState(
    () => localStorage.getItem(seenRelease) !== releaseTitle,
  );
  if (!show) return null;
  function done() {
    setShow(false);
    try {
      localStorage.setItem(seenRelease, releaseTitle);
    } catch {}
  }
  return (
    <Modal title="What’s new" close={done}>
      <strong style={{ color: "var(--accent)" }}>{releaseTitle}</strong>
      <ul
        style={{
          lineHeight: 1.5,
          paddingLeft: 20,
          overflowY: "auto",
          maxHeight: "45vh",
        }}
      >
        {releaseItems.map((x) => (
          <li key={x} style={{ marginBottom: 10 }}>
            {x.replace(/^- /, "")}
          </li>
        ))}
      </ul>
      <div className="row">
        <small className="grow">Find all release notes in Settings.</small>
        <button className="primary" onClick={done}>
          Got it
        </button>
      </div>
    </Modal>
  );
}
const pages = {
  "What's new": changes,
  "Starframe license": license,
  "Terms of Use": terms,
  "Privacy policy": privacy,
  "Third-party licenses": notices,
};
export function About() {
  const { p } = useData();
  const [checking, setChecking] = useState(false),
    [result, setResult] = useState(""),
    [newer, available] = useState(false);
  async function check(open = false) {
    setChecking(true);
    try {
      const r = await call("check_version", { open });
      available(r.newer);
      setResult(
        r.newer
          ? r.tag + " available"
          : "No newer release available. Latest release · " + r.tag,
      );
    } catch {
      available(false);
      setResult("Could not check releases. Try again later.");
    } finally {
      setChecking(false);
    }
  }
  const [page, open] = useState<keyof typeof pages | null>(null);
  const [search, filter] = useState("");
  return (
    <div className="panel">
      <h2>Application updates</h2>
      <label className="row">
        <input
          type="checkbox"
          checked={p.checkUpdates}
          onChange={() =>
            pref({ checkUpdates: !p.checkUpdates, autoInstall: false })
          }
        />
        Check for a newer release at startup, at most once a day
      </label>
      <label className="row">
        <input
          type="checkbox"
          disabled={!p.checkUpdates}
          checked={p.checkUpdates && p.autoInstall}
          onChange={() => pref({ autoInstall: !p.autoInstall })}
        />
        Automatically download verified updates and open setup
      </label>
      <p>
        Setup asks you to accept the license. Unsigned or mismatched updates are
        blocked.
      </p>
      <button disabled={checking || p.offlineMode} onClick={() => check()}>
        {checking ? "Checking…" : "Check for updates"}
      </button>
      {newer && (
        <button
          disabled={checking || p.offlineMode}
          onClick={() => check(true)}
        >
          View release
        </button>
      )}
      <p role="status">{p.offlineMode ? "Offline mode is on" : result}</p>
      <h2>Starframe on GitHub</h2>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {Object.entries({
          Project: "",
          Releases: "releases",
          Roadmap: "blob/main/ROADMAP.md",
          "User guide": "blob/main/docs/GUIDE.md",
          "YouTube setup": "blob/main/docs/YOUTUBE.md",
          Changelog: "blob/main/docs/CHANGELOG.md",
        }).map(([label, path]) => (
          <button
            key={label}
            disabled={p.offlineMode}
            onClick={() =>
              call("browser", {
                url: "https://github.com/ExactlySol/Starframe/" + path,
              }).catch(() => setResult("Could not open GitHub."))
            }
          >
            {label}
          </button>
        ))}
      </div>
      <h2>Legal &amp; Licenses</h2>
      <p>
        {releaseTitle} · Free, non-commercial project · Personal use only · No
        redistribution
      </p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {(Object.keys(pages) as (keyof typeof pages)[]).map((k) => (
          <button
            key={k}
            onClick={() => {
              filter("");
              open(k);
            }}
          >
            {k}
          </button>
        ))}
      </div>
      {page && (
        <Modal title={page} close={() => open(null)}>
          {page === "Third-party licenses" && (
            <input
              autoFocus
              aria-label="Filter dependencies"
              placeholder="Filter dependencies"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          )}
          <div
            tabIndex={0}
            style={{
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              maxHeight: "55vh",
              overflowY: "auto",
              userSelect: "text",
              lineHeight: 1.6,
              paddingRight: 12,
            }}
          >
            {page === "Third-party licenses"
              ? notices
                  .split("=== PACKAGE ===")
                  .filter(
                    (s) =>
                      s.trim() &&
                      s
                        .trim()
                        .split("\\n")[0]
                        .toLowerCase()
                        .includes(search.trim().toLowerCase()),
                  )
                  .map((s) => {
                    const [title, ...lines] = s.trim().split("\\n");
                    return (
                      <details key={title}>
                        <summary style={{ cursor: "pointer", padding: 6 }}>
                          {title}
                        </summary>
                        {lines.join("\\n")}
                      </details>
                    );
                  })
              : pages[page].replace(/^# /gm, "")}
          </div>
        </Modal>
      )}
    </div>
  );
}
