import { useState } from "react";
import { Modal } from "./ui";
import changes from "../CHANGELOG.md?raw";
import terms from "../TERMS.md?raw";
import privacy from "../PRIVACY.md?raw";
import notices from "../NOTICES.txt?raw";
const pages = {
  "What's new": changes,
  "Terms of Use": terms,
  "Privacy policy": privacy,
  "Third-party licenses": notices,
};
export function About() {
  const [page, open] = useState<keyof typeof pages | null>(null);
  const [search, filter] = useState("");
  return (
    <div className="panel">
      <h2>Legal &amp; Licenses</h2>
      <p>
        Starframe v1.0.0 · Free, non-commercial project · License pending review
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
              : pages[page].replace(/^# /, "")}
          </div>
        </Modal>
      )}
    </div>
  );
}
