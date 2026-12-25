import { useState } from "react";
import { Check, Copy, ExternalLink, FolderOpen } from "lucide-react";
import { call, copy, pick, toast, update } from "./store";
import { Modal } from "./ui";

type Client = { path: string; project: string };
const scope =
  "https://www.googleapis.com/auth/youtube.upload\nhttps://www.googleapis.com/auth/youtube.readonly";
const pages = [
  {
    name: "Create a Google Cloud project",
    page: "projectcreate",
    action: "Open Google Cloud",
    instructions: [
      "Sign in with the Google account you use for YouTube.",
      "In Project name, enter Starframe. Leave the generated project ID as it is and click Create.",
      "Wait for Google to finish. Select Starframe in the project menu at the top. Keep it selected throughout setup.",
    ],
  },
  {
    name: "Enable YouTube uploads",
    page: "apis/library/youtube.googleapis.com",
    action: "Open YouTube Data API v3",
    instructions: [
      "Check that Starframe is selected in the top bar.",
      "Click Enable. When you see Manage or API enabled, return to Starframe.",
    ],
  },
  {
    name: "Set up Google sign-in",
    page: "auth/branding",
    action: "Open Branding",
    instructions: [
      "Click Get started. Enter Starframe for the app name and choose your email for support.",
      "Click Next. Under Audience, choose External and continue.",
      "Enter your email for contact information. Review Google’s terms and finish with Create.",
    ],
  },
  {
    name: "Add your YouTube account",
    page: "auth/audience",
    action: "Open Audience",
    instructions: [
      "Scroll down to Test users and click Add users.",
      "Enter the email you use to manage your YouTube channel. Click Save and check that the email appears in the list.",
    ],
  },
  {
    name: "Allow video uploads",
    page: "auth/scopes",
    action: "Open Data Access",
    instructions: [
      "Copy the permission below, then open Data Access.",
      "Click Add or remove scopes. Under Manually add scopes, paste both addresses with Ctrl+V.",
      "Click Add to table, then Update and Save.",
    ],
    permission: true,
  },
  {
    name: "Download your desktop client",
    page: "apis/credentials",
    action: "Open Credentials",
    instructions: [
      "Click Create credentials and choose OAuth client ID.",
      "Choose Desktop app, name it Starframe and click Create.",
      "Click Download JSON before closing the dialog. Save the file in Downloads and keep it private.",
    ],
  },
  {
    name: "Connect your channel",
    instructions: [
      "Click Find download and check that the file belongs to your Starframe project.",
      "Click Sign in with Google. Choose the account you added as a test user and choose your intended channel (including a Brand Account), and allow both permissions. If Google blocks access, verify the test Gmail belongs to this exact client project.",
    ],
  },
];
const cloud = (page: string) =>
  call("browser", { url: "https://console.cloud.google.com/" + page });
export function YouTubeSetup({ close }: { close: () => void }) {
  const [step, S] = useState(0),
    [found, F] = useState<Client[]>([]),
    [chosen, C] = useState<Client>(),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  const current = pages[step];
  async function find() {
    E("");
    C(undefined);
    F([]);
    try {
      const candidates = await call<Client[]>("find_client");
      F(candidates);
      if (candidates.length === 1) C(candidates[0]);
      if (!candidates.length)
        E(
          "No Desktop app JSON found in Downloads. Download it from Google or choose a file below.",
        );
    } catch {
      E("Couldn’t check Downloads. Choose your JSON file below.");
    }
  }
  async function choose() {
    const path = await pick("json");
    if (!path) return;
    E("");
    F([]);
    C(undefined);
    try {
      C(await call<Client>("client_info", { path }));
    } catch (e) {
      E(String(e));
    }
  }
  async function signIn() {
    if (!chosen) return;
    B(true);
    E("");
    try {
      await call("connect", { path: chosen.path });
      const channels = await call("accounts");
      update({ channels, connected: !!channels.selected });
      close();
      const account = channels.profiles.find(
        (x: { id: string }) => x.id === channels.selected,
      );
      toast("Connected to " + account.name + " · " + account.id);
    } catch (e) {
      E(String(e));
    } finally {
      B(false);
    }
  }
  return (
    <Modal title="Connect YouTube" close={busy ? undefined : close}>
      {busy ? (
        <>
          <p>
            Finish signing in with Google in your browser, then return here. No
            video will be uploaded.
          </p>
          {chosen?.project && (
            <p>
              Blocked by Google? Check that your managing Gmail is listed under
              Audience in {chosen.project}. Cancel here to open that project.
            </p>
          )}
          <button onClick={() => call("cancel_connect")}>Cancel sign-in</button>
        </>
      ) : (
        <>
          <div className="yt-guide" aria-live="polite">
            <small>
              Step {step + 1} of {pages.length}
            </small>
            <progress
              aria-label="Connection setup"
              value={step + 1}
              max={pages.length}
            />
            <h3>{current.name}</h3>
            {step === 0 && (
              <p>
                Google needs a project to let Starframe upload to your channel.
                Each step opens in your browser. Return here when you’re done
                and click Next.
              </p>
            )}
            <ol>
              {current.instructions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </div>
          {current.permission && (
            <button className="soft" onClick={() => copy(scope)}>
              <Copy /> Copy upload and channel permissions
            </button>
          )}
          {current.page ? (
            <button className="soft" onClick={() => cloud(current.page!)}>
              {current.action}
              <ExternalLink />
            </button>
          ) : (
            <div className="yt-import">
              <div className="row">
                <button className="soft" onClick={find}>
                  Find download
                </button>
                <button onClick={choose}>
                  <FolderOpen /> Choose JSON
                </button>
              </div>
              {found.length > 1 && (
                <label>
                  Choose the correct project
                  <select
                    value={chosen?.path || ""}
                    onChange={(e) =>
                      C(found.find((x) => x.path === e.target.value))
                    }
                  >
                    <option value="">Select a client</option>
                    {found.map((x) => (
                      <option key={x.path} value={x.path}>
                        {x.project} · {x.path.split("\\").pop()}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {chosen && (
                <div className="row">
                  <Check className="green" />
                  <span className="ell" title={chosen.path}>
                    {chosen.project || "Desktop client"} ·{" "}
                    {chosen.path.split("\\").pop()}
                  </span>
                </div>
              )}
              {chosen?.project && (
                <details>
                  <summary>
                    Using a Brand Account or seeing Access blocked?
                  </summary>
                  <p>
                    Use the Gmail that manages the Brand Account. For a project
                    in Testing, add that Gmail as a test user in this exact
                    project. Save both permissions in Data Access. Then sign in
                    again and choose the intended YouTube channel.
                  </p>
                  <button
                    onClick={() =>
                      cloud(
                        "auth/audience?project=" +
                          encodeURIComponent(chosen.project),
                      )
                    }
                  >
                    Check test users in {chosen.project}
                  </button>
                  <button
                    onClick={() =>
                      cloud(
                        "auth/scopes?project=" +
                          encodeURIComponent(chosen.project),
                      )
                    }
                  >
                    Check permissions
                  </button>
                  <p>
                    Confirm the channel name and ID in Settings before
                    uploading. Connecting alone sends no videos.
                  </p>
                </details>
              )}
              {error && <p role="alert">{error}</p>}
              <small>
                Starframe checks files locally. Never paste your JSON into chat.
              </small>
              {chosen && (
                <button className="primary" onClick={signIn}>
                  Sign in with Google <ExternalLink />
                </button>
              )}
            </div>
          )}
          <div className="row yt-nav">
            {step > 0 && <button onClick={() => S(step - 1)}>Back</button>}
            <div className="grow" />
            {step < pages.length - 1 && (
              <button className="primary" onClick={() => S(step + 1)}>
                Next
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
