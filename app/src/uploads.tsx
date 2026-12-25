import { useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, put, toast, data, ask, useData } from "./store";
import { Modal } from "./ui";
type Job = {
  job: string;
  id: string;
  channel: string;
  title: string;
  privacy: string;
  confirmed: true;
  status: "Paused" | "Waiting" | "Sending" | "Stopping";
  message: string;
};
const key = "starframe.pendingUploads";
function restore(): Job[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]").map((x: Job) => ({
      ...x,
      status: "Paused",
      message: "Interrupted. Check channel before resuming.",
    }));
  } catch {
    return [];
  }
}
let jobs = restore(),
  active: Job | undefined,
  progress = 0,
  revision = 0;
const watchers = new Set<() => void>();
function redraw() {
  revision++;
  watchers.forEach((f) => f());
}
function save() {
  localStorage.setItem(key, JSON.stringify(jobs));
  redraw();
}
function subscribe(fn: () => void) {
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
  };
}
export async function queueUpload(_: string, args: Record<string, any>) {
  if (!args.channel || args.channel !== data().channels.selected)
    throw Error("Select the intended YouTube channel first.");
  if (jobs.some((j) => j.id === args.id && j.channel === args.channel))
    throw Error("This clip is already in Uploads.");
  const job = {
    ...args,
    job: crypto.randomUUID(),
    status: "Waiting",
    message: "",
  } as Job;
  jobs.push(job);
  try {
    save();
  } catch {
    jobs.pop();
    throw Error(
      "Unable to save the upload queue. Free local storage before retrying.",
    );
  }
  void pump();
  return { queued: true } as any;
}
async function pump() {
  if (active) return;
  const job = jobs.find((j) => j.status === "Waiting");
  if (!job) return;
  active = job;
  progress = 0;
  job.status = "Sending";
  save();
  let stop: (() => void) | undefined;
  try {
    stop = await listen<number>("upload-progress", (e) => {
      progress = e.payload;
      redraw();
    });
    if ((job as Job).status === "Stopping") throw Error("Transfer stopped");
    const { status, message, ...args } = job;
    const result = await call("upload", args);
    put(result.clip);
    toast(
      result.warning ||
        "Uploaded " +
          job.title +
          " · " +
          (result.privacy || "check visibility"),
    );
    jobs = jobs.filter((j) => j !== job);
    save();
    await call("discard_upload", { id: job.job }).catch(() => {});
  } catch (e) {
    job.status = "Paused";
    job.message = String(e);
  } finally {
    stop?.();
    active = undefined;
    save();
    void pump();
  }
}
export function Uploads() {
  const [show, open] = useState(false);
  const { channels, p } = useData();
  useSyncExternalStore(subscribe, () => revision);
  if (!jobs.length) return null;
  return (
    <>
      <button onClick={() => open(true)}>Uploads · {jobs.length}</button>
      {show && (
        <Modal title="YouTube uploads" close={() => open(false)}>
          {jobs.map((j) => (
            <div className="panel" key={j.job}>
              <strong>{j.title}</strong>
              <p>
                {channels.profiles.find((x) => x.id === j.channel)?.name} ·{" "}
                {j.channel} · {j.privacy}
              </p>
              <p>
                {j.status} {j.message}
              </p>
              {j === active ? (
                <>
                  <progress max={1} value={progress} />
                  <button
                    disabled={j.status === "Stopping"}
                    onClick={() => {
                      j.status = "Stopping";
                      save();
                      call("cancel_upload").catch(toast);
                    }}
                  >
                    Cancel transfer
                  </button>
                  <small>
                    Stops after the current request. A completed video may
                    already be online.
                  </small>
                </>
              ) : (
                <>
                  {j.status === "Paused" && (
                    <button
                      disabled={
                        p.offlineMode ||
                        !p.nativeYoutube ||
                        j.channel !== channels.selected
                      }
                      onClick={() => {
                        j.status = "Waiting";
                        j.message = "";
                        save();
                        void pump();
                      }}
                    >
                      Resume
                    </button>
                  )}
                  <button
                    disabled={!!active && j.status === "Paused"}
                    onClick={async () => {
                      if (j.status === "Waiting") {
                        j.status = "Paused";
                        save();
                        return;
                      }
                      if (
                        await ask(
                          "Discard this local upload and its resume data? This does not remove a video already on YouTube.",
                        )
                      ) {
                        await call("discard_upload", { id: j.job });
                        jobs = jobs.filter((x) => x !== j);
                        save();
                      }
                    }}
                  >
                    {j.status === "Waiting"
                      ? "Cancel queued upload"
                      : "Discard"}
                  </button>
                </>
              )}
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}
