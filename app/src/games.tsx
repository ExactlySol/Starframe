import { useEffect, useRef, useState } from "react";
import { Gamepad2, ChevronDown, Search } from "lucide-react";
import { call, data, pref, toast } from "./store";

// Only send public app IDs during automatic lookup. Never send private
// folder names or file paths to the store.
const catalog: Record<string, number> = {
  deadlock: 1422450,
  counterstrike2: 730,
  cs2: 730,
  csgo: 730,
  counterstrikeglobaloffensive: 730,
  garrysmod: 4000,
  gmod: 4000,
  overwatch: 2357570,
  overwatch2: 2357570,
  apexlegends: 1172470,
  dota2: 570,
  teamfortress2: 440,
  tf2: 440,
  portal2: 620,
  portal: 400,
  halflife2: 220,
  pubg: 578080,
  pubgbattlegrounds: 578080,
  rust: 252490,
  terraria: 105600,
  stardewvalley: 413150,
  eldenring: 1245620,
  helldivers2: 553850,
  cyberpunk2077: 1091500,
  baldursgate3: 1086940,
  gtav: 271590,
  grandtheftautov: 271590,
  gta5: 271590,
  reddeadredemption2: 1174180,
  rainbow6siege: 359550,
  rainbowsixsiege: 359550,
  tomclancysrainbowsixsiege: 359550,
  marvelrivals: 2767030,
  lethalcompany: 1966720,
  phasmophobia: 739630,
  destiny2: 1085660,
  warframe: 230410,
  rocketleague: 252950,
  callofduty: 1938090,
  forzahorizon5: 1551360,
  amongus: 945360,
  deadbydaylight: 381210,
  thefinals: 2073850,
  palworld: 1623730,
  deeprockgalactic: 548430,
  dayz: 221100,
  arcraiders: 1808500,
  left4dead2: 550,
  geometrydash: 322170,
  warthunder: 236390,
  unturned: 304930,
};
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function useSteam(games: string[], enabled: boolean) {
  type Info = { id?: number; title?: string; epic?: string };
  const installedGames = useRef<Promise<Record<string, Info>> | null>(null);
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    (async () => {
      const installed = await (installedGames.current ??= call<
        Record<string, Info>
      >("installed_games").catch(() => ({}) as Record<string, Info>));
      const aliases = new Map(
        Object.entries(installed)
          .filter(([n]) => key(n))
          .map(([n, v]) => [key(n), v]),
      );
      for (const name of games) {
        if (stop || !data().p.steam) return;
        const info = installed[name.toLowerCase()] || aliases.get(key(name));
        const id = info?.id || catalog[key(name)];
        const epic = info?.epic;
        if ((!epic && !id) || tried.current.has(name)) continue;
        tried.current.add(name);
        let title = info?.title || data().p.gameTitles[name];
        if (!title && id && !data().p.offlineMode)
          title = await call("steam_title", { appId: id }).catch(() => null);
        if (stop || !data().p.steam) {
          tried.current.delete(name);
          return;
        }
        if (
          title &&
          !data().p.gameTitles[name] &&
          !data().p.games.includes(name)
        )
          await pref({ gameTitles: { ...data().p.gameTitles, [name]: title } });
        if (data().p.icons[name]) {
          if (!title) tried.current.delete(name);
          continue;
        }
        const local = epic
          ? await call("epic_icon", { app: epic }).catch(() => null)
          : null;
        const icon =
          local ||
          (id
            ? await call("steam_icon", { appId: id }).catch(() => null)
            : null);
        if (icon?.src && data().p.steam && !data().p.icons[name])
          await pref({ icons: { ...data().p.icons, [name]: icon.src } });
        if (!icon || !title) tried.current.delete(name);
      }
    })();
    return () => {
      stop = true;
    };
  }, [games.join("\0"), enabled, data().p.offlineMode]);
}
export function Glyph({ name }: { name: string }) {
  const src = data().p.icons[name];
  return src ? (
    <img className="glyph" src={src} alt="" />
  ) : (
    <Gamepad2 className="glyph" />
  );
}
export function GameMenu({
  options,
  value,
  set,
  label,
}: {
  options: string[];
  value: string;
  set: (s: string) => void;
  label: string;
}) {
  const [open, O] = useState(false);
  return (
    <div
      className="game-menu"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) O(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          O(false);
          e.stopPropagation();
        }
      }}
    >
      <button type="button" className="soft" onClick={() => O(!open)}>
        <Glyph name={value} />
        <span className="ell">{value || label}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="game-options scroll">
          {["", ...options].map((x) => (
            <button
              type="button"
              className={value === x ? "active" : ""}
              key={x}
              onClick={() => {
                O(false);
                set(x);
              }}
            >
              <Glyph name={x} />
              {x || label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function Assignment({
  value,
  games,
}: {
  value: string;
  games: string[];
}) {
  const [name, N] = useState(value);
  return (
    <>
      <label>
        Choose game
        <select
          aria-label="Choose game"
          value={games.includes(name) ? name : ""}
          onChange={(e) => N(e.target.value)}
        >
          <option value="">Enter a game below</option>
          {games.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </label>
      <label>
        Game name
        <input name="game" value={name} onChange={(e) => N(e.target.value)} />
      </label>
    </>
  );
}
export function SteamSearch({
  name,
  choose,
}: {
  name: string;
  choose: (src: string) => void;
}) {
  const [query, Q] = useState(name),
    [results, R] = useState<{ id: number; name: string }[]>([]),
    [busy, B] = useState(false);
  async function search() {
    B(true);
    try {
      const list = await call("steam_search", { query });
      R(list);
      if (!list.length) toast("No matching Steam games");
    } finally {
      B(false);
    }
  }
  return (
    <div>
      <div className="row">
        <input
          placeholder="Search Steam for artwork"
          value={query}
          onChange={(e) => Q(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") search();
          }}
        />
        <button type="button" disabled={busy} onClick={search}>
          <Search />
          Search
        </button>
      </div>
      <div className="results scroll">
        {results.map((item) => (
          <button
            disabled={busy}
            type="button"
            key={item.id}
            onClick={async () => {
              B(true);
              try {
                choose((await call("steam_icon", { appId: item.id })).src);
                R([]);
                Q(item.name);
              } finally {
                B(false);
              }
            }}
          >
            {item.name}
          </button>
        ))}
      </div>
    </div>
  );
}
