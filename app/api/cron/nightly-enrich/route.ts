import { IGDB_REFRESH_MS } from "@/lib/igdbRatings";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { enrichSingleGame } from "@/lib/enrichGame";

const GAMES_PER_RUN = 350;

type BeforeAfterSnapshot = {
  coverArtUrl: string | null;
  metacriticScore: number | null;
  igdbCriticScore: number | null;
  igdbCriticCount: number | null;
  igdbCommunityScore: number | null;
  igdbCommunityCount: number | null;

  hltbMain: number | null;
  hltbMainExtra: number | null;
  hltbCompletionist: number | null;
  releaseDate: Date | null;
};



export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");

if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
  return NextResponse.json(
    { error: "Unauthorized" },
    { status: 401 },
  );
}

  const run = await prisma.enrichmentRun.create({
    data: {
      source: "vercel-cron",
      startedAt: new Date(),
    },
  });

  const games = await prisma.game.findMany({
    where: {
      OR: [
        { coverArtUrl: null },
        { metacriticScore: null },
        { metacriticScore: { lt: 0 } },
        { metacriticScore: { gt: 100 } },
        { igdbCriticScore: null },
        { igdbCriticScore: { lt: 0 } },
        { igdbCriticScore: { gt: 100 } },
        { igdbCommunityScore: null },
        { igdbCommunityScore: { lt: 0 } },
        { igdbCommunityScore: { gt: 100 } },
        { igdbRatingsCheckedAt: null },
        { igdbRatingsCheckedAt: { lt: new Date(Date.now() - IGDB_REFRESH_MS) } },
        { hltbMain: null },
        { releaseDate: null },
      ],
    },
    orderBy: {
      updatedAt: "asc",
    },
    take: GAMES_PER_RUN,
    select: {
      id: true,
      title: true,
    },
  });

  let gamesUpdated = 0;
  let gamesFailed = 0;

  const results: {
    id: number;
    title: string;
    status: "checked" | "updated" | "failed";
    changedFields: string[];
    error?: string;
  }[] = [];

  for (const game of games) {
    try {
      const before = await getSnapshot(game.id);

      await enrichSingleGame(game.id);

      const after = await getSnapshot(game.id);

      const changedFields = getChangedFields(before, after);
      const status = changedFields.length > 0 ? "updated" : "checked";

      if (status === "updated") {
        gamesUpdated += 1;
      }

      await prisma.enrichmentLog.create({
        data: {
          runId: run.id,
          gameId: game.id,
          gameTitle: game.title,
          status,
          changedFields,
        },
      });

      results.push({
        id: game.id,
        title: game.title,
        status,
        changedFields,
      });
    } catch (error) {
      gamesFailed += 1;

      const message =
        error instanceof Error ? error.message : "Unknown error";

      await prisma.enrichmentLog.create({
        data: {
          runId: run.id,
          gameId: game.id,
          gameTitle: game.title,
          status: "failed",
          changedFields: [],
          error: message,
        },
      });

      results.push({
        id: game.id,
        title: game.title,
        status: "failed",
        changedFields: [],
        error: message,
      });
    }

    await sleep(1000);
  }

  await prisma.enrichmentRun.update({
    where: {
      id: run.id,
    },
    data: {
      finishedAt: new Date(),
      gamesChecked: games.length,
      gamesUpdated,
      gamesFailed,
    },
  });

  return NextResponse.json({
    ok: true,
    runId: run.id,
    checked: games.length,
    updated: gamesUpdated,
    failed: gamesFailed,
    results,
  });
}

async function getSnapshot(gameId: number): Promise<BeforeAfterSnapshot> {
  const game = await prisma.game.findUnique({
    where: {
      id: gameId,
    },
    select: {
      coverArtUrl: true,
      metacriticScore: true,
      igdbCriticScore: true,
      igdbCriticCount: true,
      igdbCommunityScore: true,
      igdbCommunityCount: true,

      hltbMain: true,
      hltbMainExtra: true,
      hltbCompletionist: true,
      releaseDate: true,
    },
  });

  if (!game) {
    throw new Error(`Game ${gameId} not found`);
  }

  return game;
}

function getChangedFields(
  before: BeforeAfterSnapshot,
  after: BeforeAfterSnapshot,
) {
  const changedFields: string[] = [];

  for (const field of ["igdbCriticScore", "igdbCriticCount", "igdbCommunityScore", "igdbCommunityCount"] as const) {
    if (before[field] !== after[field]) changedFields.push(field);
  }

  if (before.coverArtUrl !== after.coverArtUrl) {
    changedFields.push("coverArtUrl");
  }

  if (before.metacriticScore !== after.metacriticScore) {
    changedFields.push("metacriticScore");
  }

  if (before.hltbMain !== after.hltbMain) {
    changedFields.push("hltbMain");
  }

  if (before.hltbMainExtra !== after.hltbMainExtra) {
    changedFields.push("hltbMainExtra");
  }

  if (before.hltbCompletionist !== after.hltbCompletionist) {
    changedFields.push("hltbCompletionist");
  }

  const beforeRelease = before.releaseDate?.toISOString() ?? null;
  const afterRelease = after.releaseDate?.toISOString() ?? null;

  if (beforeRelease !== afterRelease) {
    changedFields.push("releaseDate");
  }

  return changedFields;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}