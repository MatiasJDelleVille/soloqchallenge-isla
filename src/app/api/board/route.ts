import { NextRequest, NextResponse } from "next/server";
import { getBoard, getManyCachedStats, getPlayers, setBoardEntries } from "@/lib/kv";
import { headline, lolStatsCacheKey, tftStatsCacheKey } from "@/lib/statsService";

/**
 * The roster plus what was last saved for each player. Never calls Riot, so it
 * answers right away however long ago anyone refreshed.
 */
export async function GET(req: NextRequest) {
  const game = req.nextUrl.searchParams.get("game");
  if (game !== "lol" && game !== "tft") {
    return NextResponse.json({ error: "game debe ser lol o tft" }, { status: 400 });
  }

  try {
    const [players, board] = await Promise.all([
      getPlayers(`players:${game}`),
      getBoard(game),
    ]);

    // Players whose stats were saved before the board existed, and who haven't
    // changed since, are filled in from their cached stats.
    const missing = players.filter((p) => !board[p.puuid]);
    if (missing.length > 0) {
      const cacheKey = game === "lol" ? lolStatsCacheKey : tftStatsCacheKey;
      const cached = await getManyCachedStats<Parameters<typeof headline>[0] & { incomplete?: boolean }>(
        missing.map((p) => cacheKey(p.puuid, p.region))
      );
      const found: Record<string, unknown> = {};
      missing.forEach((p, i) => {
        const body = cached[i];
        if (body && !body.incomplete) found[p.puuid] = headline(body);
      });
      await setBoardEntries(game, found);
      Object.assign(board, found);
    }

    return NextResponse.json({ players, board });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error desconocido" },
      { status: 500 }
    );
  }
}
