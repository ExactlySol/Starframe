import { useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, put, retry, pause, toast, data } from "./store";
import { Modal } from "./ui";
type Entry = { op: "export" | "sequence"; args: Record<string, any> };
type Job = Entry & {
  key: string;
  status:
    | "Waiting"
    | "Encoding"
    | "Completed"
    | "Failed"
    | "Cancelled"
    | "Cancelling";
  progress: number;
  message: string;
};
const recoveryKey = "starframe.pendingExports";
function recover(): Job[] {
  try {
    return JSON.parse(localStorage.getItem(recoveryKey) || "[]")
      .filter((j: Job) => j.op === "export" || j.op === "sequence")
      .map((j: Job) => ({
        ...j,
        status: "Waiting",
        progress: 0,
        message:
          "Recovered after interruption. Check for an existing output before restarting.",
      }));
  } catch {
    return [];
  }
}
let jobs: Job[] = recover(),
  paused = jobs.length > 0,
  active: Job | undefined,
  revision = 0;
const listeners = new Set<() => void>();
function refresh(persist = true) {
  if (persist)
    try {
      localStorage.setItem(
        recoveryKey,
        JSON.stringify(
          jobs.filter((j) => j.status === "Encoding" || j.status === "Waiting"),
        ),
      );
    } catch {
      toast("Unable to save export queue for recovery.");
    }
  revision++;
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const encoding = () => !!active;
export function enqueue(entries: Entry[]) {
  for (const entry of entries)
    jobs.push({
      ...entry,
      key: crypto.randomUUID(),
      status: "Waiting",
      progress: 0,
      message: "",
    });
  toast("Added " + entries.length + " to the export queue");
  refresh();
  void run();
}
async function run() {
  if (active || paused) return;
  const job = jobs.find((j) => j.status === "Waiting");
  if (!job) return;
  if (data().busy) {
    setTimeout(run, 500);
    return;
  }
  active = job;
  job.status = "Encoding";
  pause({ busy: true });
  refresh();
  let off: (() => void) | undefined;
  try {
    off = await listen<number>("progress", (e) => {
      job.progress = e.payload;
      refresh(false);
    });
    const args = { ...job.args };
    if (job.op === "export" && !args.end)
      args.end = (await call("metadata", { id: args.id })).duration;
    if (active?.status === "Cancelling") {
      job.status = "Cancelled";
      return;
    }
    const result = await call(job.op, args);
    job.message = result.path;
    job.status = "Completed";
    job.progress = 1;
    job.args = { name: args.name };
    if (result.id) {
      put(result);
      retry();
    }
  } catch (e) {
    job.message = String(e);
    job.status = active?.status === "Cancelling" ? "Cancelled" : "Failed";
  } finally {
    off?.();
    active = undefined;
    pause({ busy: false });
    refresh();
    setTimeout(run, 80);
  }
}
function move(job: Job, dir: number) {
  const pending = jobs.filter((j) => j.status === "Waiting"),
    other = pending[pending.indexOf(job) + dir];
  if (other) {
    const a = jobs.indexOf(job),
      b = jobs.indexOf(other);
    jobs[a] = other;
    jobs[b] = job;
    refresh();
  }
}
export function QueueButton() {
  useSyncExternalStore(subscribe, () => revision);
  const [open, O] = useState(false);
  return (
    <>
      <button onClick={() => O(true)}>
        {paused ? "Paused queue" : "Export queue"} ·{" "}
        {
          jobs.filter((j) =>
            ["Encoding", "Waiting", "Cancelling"].includes(j.status),
          ).length
        }
      </button>
      {open && (
        <Modal title="Export queue" close={() => O(false)}>
          <small>
            One export at a time. Keep Starframe open until finished.
          </small>
          <button
            onClick={() => {
              paused = !paused;
              refresh();
              void run();
            }}
          >
            {paused ? "Resume queue" : "Pause pending"}
          </button>
          {!jobs.length && <p>No exports queued.</p>}
          {jobs.map((j) => (
            <div className="job" key={j.key}>
              <b>{j.args.name}</b>
              <div className="row wrap">
                <span>{j.status}</span>
                {j.status === "Encoding" && (
                  <progress max={1} value={j.progress} />
                )}
                {j.status === "Waiting" && (
                  <>
                    <button onClick={() => move(j, -1)}>↑</button>
                    <button onClick={() => move(j, 1)}>↓</button>
                  </>
                )}
                {["Waiting", "Encoding"].includes(j.status) && (
                  <button
                    onClick={() => {
                      if (active === j) {
                        j.status = "Cancelling";
                        void call("cancel");
                      } else j.status = "Cancelled";
                      refresh();
                    }}
                  >
                    Cancel
                  </button>
                )}
                {["Failed", "Cancelled"].includes(j.status) && (
                  <button
                    onClick={() => {
                      j.status = "Waiting";
                      j.progress = 0;
                      j.message = "";
                      refresh();
                      void run();
                    }}
                  >
                    Retry
                  </button>
                )}
              </div>
              <small className="path">{j.message}</small>
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}
