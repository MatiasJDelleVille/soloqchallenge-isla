"use client";

import { useEffect, useMemo, useState } from "react";
import type { Player } from "@/lib/kv";
import PlayerRow, { type Stats } from "@/components/PlayerRow";
import type { MatchSummary } from "@/components/MatchItem";
import PlayerCardMobile from "@/components/PlayerCardMobile";
import NextUpdateTimer from "@/components/NextUpdateTimer";
import { computeLpGaps, eloScore } from "@/lib/rank";

// Matches the server cron's cadence (.github/workflows/refresh.yml) so the
// client poll is just picking up data the backend already refreshed, not
// triggering the Riot lookups itself.
const POLL_MS = 10 * 60 * 1000;

type RankedEntry = NonNullable<NonNullable<Stats>["ranked"]>;

function winrateScore(ranked: RankedEntry | null) {
  if (!ranked) return -1;
  const total = ranked.wins + ranked.losses;
  return total > 0 ? ranked.wins / total : -1;
}

type SortKey = "winrate" | "elo";
type SortDir = "asc" | "desc";

function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  return (
    <th
      onClick={onClick}
      className="px-4 py-3 text-left text-white/60 font-medium cursor-pointer select-none hover:text-white transition whitespace-nowrap"
    >
      {label}{" "}
      <span className={active ? "text-white" : "text-white/20"}>
        {active ? (dir === "desc" ? "▼" : "▲") : "▲"}
      </span>
    </th>
  );
}

export default function Home() {
  const [players, setPlayers] = useState<Player[]>([]);
  const [statsMap, setStatsMap] = useState<Record<string, Stats>>({});
  const [errorMap, setErrorMap] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);
  // True from the start: opening the page always checks for news.
  const [refreshing, setRefreshing] = useState(true);
  // Separate from an empty roster: the players list request itself failed
  // (e.g. Redis is over its request quota). Showing "no players yet" in that
  // case would be misleading, so it's tracked and hidden separately.
  const [playersLoadError, setPlayersLoadError] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("elo");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [filter, setFilter] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("soloq-sort");
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved) as { key?: SortKey; dir?: SortDir };
      if (parsed.key) setSortKey(parsed.key);
      if (parsed.dir) setSortDir(parsed.dir);
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem("soloq-sort", JSON.stringify({ key: sortKey, dir: sortDir }));
  }, [sortKey, sortDir]);

  useEffect(() => {
    const loadPlayer = (p: Player) =>
      fetch(`/api/stats?puuid=${p.puuid}&region=${p.region}`)
        .then((res) => res.json())
        .catch(() => ({ error: "No se pudo cargar" }))
        .then((d) => {
          if (!d.error) {
            setStatsMap((prev) => ({ ...prev, [p.id]: d as Stats }));
            setErrorMap((prev) => ({ ...prev, [p.id]: null }));
            return;
          }
          // Whatever was already on screen stays; the error only shows for a
          // player there's nothing saved about.
          setStatsMap((prev) => {
            const shown = prev[p.id];
            return shown ? { ...prev, [p.id]: { ...shown, pending: false } } : prev;
          });
          setErrorMap((prev) => ({ ...prev, [p.id]: d.error as string }));
        });

    const loadAll = () =>
      fetch("/api/board?game=lol")
        .then((res) => res.json())
        .then(async (data) => {
          if (data.error) {
            setPlayersLoadError(true);
            return;
          }
          setPlayersLoadError(false);
          const list: Player[] = data.players ?? [];
          setPlayers(list);
          // The last saved numbers go on screen right away, then each player's
          // full stats replace them as they arrive.
          setStatsMap((prev) => {
            const next = { ...prev };
            for (const p of list) {
              const saved = data.board?.[p.puuid];
              if (saved && !next[p.id]) {
                next[p.id] = { ...saved, matches: [], pending: true };
              }
            }
            return next;
          });
          setLoading(false);

          // Staggered so players with nothing cached don't all hit Riot at once.
          await Promise.all(
            list.map((p, i) =>
              new Promise((resolve) => setTimeout(resolve, i * 600)).then(() => loadPlayer(p))
            )
          );
          return list;
        })
        .finally(() => setLoading(false));

    // Opening or reloading the page asks the server to check Riot right away
    // instead of waiting for the cron. It runs after the first load so the two
    // never compute the same player at once, and only changed players are re-read.
    const refreshNow = async (list: Player[]) => {
      setRefreshing(true);
      const res = await fetch("/api/refresh?game=lol", { method: "POST" });
      const { updated = [] } = (await res.json()) as { updated?: string[] };
      for (const p of list.filter((player) => updated.includes(player.id))) {
        const d = await fetch(`/api/stats?puuid=${p.puuid}&region=${p.region}`).then((r) =>
          r.json()
        );
        if (d.error) continue;
        const fresh = d as NonNullable<Stats>;
        setStatsMap((prev) => {
          const prevStats = prev[p.id];
          // Keep any extra history pages the viewer already loaded.
          if (!prevStats || prevStats.matches.length <= fresh.matches.length) {
            return { ...prev, [p.id]: fresh };
          }
          const freshIds = new Set(fresh.matches.map((m) => m.matchId));
          const older = prevStats.matches.filter((m) => !freshIds.has(m.matchId));
          return {
            ...prev,
            [p.id]: {
              ...fresh,
              matches: [...fresh.matches, ...older],
            },
          };
        });
        setErrorMap((prev) => ({ ...prev, [p.id]: null }));
      }
    };

    loadAll()
      .then((list) => (list ? refreshNow(list) : undefined))
      // A failed refresh just leaves the cached data on screen.
      .catch(() => {})
      .finally(() => setRefreshing(false));
    let lastLoad = Date.now();
    const interval = setInterval(() => {
      if (document.hidden) return;
      lastLoad = Date.now();
      loadAll();
    }, POLL_MS);

    // A backgrounded tab skips the interval above entirely, so refresh
    // immediately when the user comes back to it instead of leaving them
    // looking at data that's been stale since before they tabbed away.
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastLoad > POLL_MS) {
        lastLoad = Date.now();
        loadAll();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const handleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const sorted = useMemo(() => {
    const filtered = players.filter((p) =>
      `${p.game_name}#${p.tag_line}`.toLowerCase().includes(filter.toLowerCase())
    );

    const dirFactor = sortDir === "desc" ? -1 : 1;

    return filtered.slice().sort((a, b) => {
      const rankedA = statsMap[a.id]?.ranked ?? null;
      const rankedB = statsMap[b.id]?.ranked ?? null;

      if (sortKey === "winrate")
        return dirFactor * (winrateScore(rankedA) - winrateScore(rankedB));
      return dirFactor * (eloScore(rankedA) - eloScore(rankedB));
    });
  }, [players, statsMap, sortKey, sortDir, filter]);

  const loadMoreMatches = async (player: Player): Promise<number> => {
    const current = statsMap[player.id];
    if (!current) return 0;

    const res = await fetch(
      `/api/stats?puuid=${player.puuid}&region=${player.region}&start=${current.matches.length}`
    );
    const data = await res.json();
    if (data.error) return 0;

    const newMatches = (data.matches ?? []) as MatchSummary[];
    setStatsMap((prev) => {
      const prevStats = prev[player.id];
      if (!prevStats) return prev;
      return {
        ...prev,
        [player.id]: { ...prevStats, matches: [...prevStats.matches, ...newMatches] },
      };
    });
    return newMatches.length;
  };

  const lpGapById = useMemo(() => {
    const eloSorted = players
      .slice()
      .sort((a, b) => eloScore(statsMap[b.id]?.ranked ?? null) - eloScore(statsMap[a.id]?.ranked ?? null));
    const gaps = computeLpGaps(eloSorted.map((p) => statsMap[p.id]?.ranked ?? null));

    const map: Record<string, { toNext: number | null; toPrevious: number | null }> = {};
    eloSorted.forEach((p, i) => {
      map[p.id] = gaps[i];
    });
    return map;
  }, [players, statsMap]);

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#0a0e1a] to-[#111827] px-4 py-12">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-1">
          <h1 className="text-3xl font-bold text-white">SoloQChallenge en la Isla</h1>
          <a href="/tft" className="text-sm text-white/40 hover:text-white transition">
            Ver TFT →
          </a>
        </div>
        <p className="text-white/40 mb-2">Progreso del grupo en el SoloQ Challenge</p>
        <NextUpdateTimer intervalMs={POLL_MS} refreshing={refreshing} />

        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Buscar jugador..."
            className="flex-1 rounded-lg bg-white/5 border border-white/10 px-4 py-2 text-white placeholder:text-white/30 outline-none focus:border-white/30"
          />
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            className="md:hidden rounded-lg bg-white/5 border border-white/10 px-4 py-2 text-white outline-none focus:border-white/30"
          >
            <option value="winrate" className="bg-[#111827]">
              Ordenar por winrate
            </option>
            <option value="elo" className="bg-[#111827]">
              Ordenar por elo
            </option>
          </select>
        </div>

        {loading && <p className="text-white/40">Cargando jugadores...</p>}

        {!loading && !playersLoadError && players.length === 0 && (
          <p className="text-white/40">
            Todavía no hay jugadores cargados.
          </p>
        )}

        {!loading && players.length > 0 && sorted.length === 0 && (
          <p className="text-white/40">Ningún jugador coincide con la búsqueda.</p>
        )}

        {sorted.length > 0 && (
          <>
            <div className="hidden md:block rounded-2xl border border-white/10 bg-white/5 backdrop-blur-sm overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="px-4 py-3 text-left text-white/60 font-medium">
                      #
                    </th>
                    <th className="px-4 py-3 text-left text-white/60 font-medium">
                      Jugador
                    </th>
                    <SortHeader
                      label="Elo"
                      active={sortKey === "elo"}
                      dir={sortDir}
                      onClick={() => handleSort("elo")}
                    />
                    <SortHeader
                      label="Winrate"
                      active={sortKey === "winrate"}
                      dir={sortDir}
                      onClick={() => handleSort("winrate")}
                    />
                    <th className="px-4 py-3 text-left text-white/60 font-medium">
                      LP hasta
                    </th>
                    <th className="px-4 py-3 text-left text-white/60 font-medium">
                      DPM
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((p, i) => (
                    <PlayerRow
                      key={p.id}
                      rank={i + 1}
                      player={p}
                      stats={statsMap[p.id] ?? null}
                      error={errorMap[p.id] ?? null}
                      loading={loading || (!statsMap[p.id] && !errorMap[p.id])}
                      lpGap={lpGapById[p.id] ?? { toNext: null, toPrevious: null }}
                      expanded={expandedId === p.id}
                      onToggle={() =>
                        setExpandedId((id) => (id === p.id ? null : p.id))
                      }
                      onLoadMoreMatches={() => loadMoreMatches(p)}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden flex flex-col gap-3">
              {sorted.map((p, i) => (
                <PlayerCardMobile
                  key={p.id}
                  rank={i + 1}
                  player={p}
                  stats={statsMap[p.id] ?? null}
                  error={errorMap[p.id] ?? null}
                  loading={loading || (!statsMap[p.id] && !errorMap[p.id])}
                  lpGap={lpGapById[p.id] ?? { toNext: null, toPrevious: null }}
                  expanded={expandedId === p.id}
                  onToggle={() => setExpandedId((id) => (id === p.id ? null : p.id))}
                  onLoadMoreMatches={() => loadMoreMatches(p)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
