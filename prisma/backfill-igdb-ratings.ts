
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { fetchIgdbRatings } from "@/lib/igdbRatings";
import { normalizeTitle } from "@/lib/enrichGame";

async function main() {
  const games = await prisma.game.findMany({
    where: {
      OR: [
        { igdbCriticScore: null },
        { igdbCommunityScore: null },
        { igdbRatingsCheckedAt: null },
      ],
    },
    include: {
      metadataOverride: true,
    },
    orderBy: {
      id: "asc",
    },
  });

  let recovered = 0;
  let criticAdded = 0;
  let communityAdded = 0;
  let unmatched = 0;
  let noRatings = 0;
  let unchanged = 0;
  let failed = 0;

  console.log(
    `Starting IGDB recovery for ${games.length} games`,
  );

  for (const [index, game] of games.entries()) {
    console.log(
      `\n[${index + 1}/${games.length}] ${game.title}`,
    );

    try {
      const override =
        game.metadataOverride?.igdbName?.trim();

      const ratings = await fetchIgdbRatings(
        override || normalizeTitle(game.title),
        {
          coverArtUrl: game.coverArtUrl,
          releaseDate: game.releaseDate,
          originalTitle: game.title,
          manualOverride: Boolean(override),
        },
      );

      if (!ratings) {
        unmatched++;
      } else {
        const newCritic =
          game.igdbCriticScore == null &&
          ratings.igdbCriticScore != null;

        const newCommunity =
          game.igdbCommunityScore == null &&
          ratings.igdbCommunityScore != null;

        // Preserve ratings already stored in the database.

        await prisma.game.update({
          where: {
            id: game.id,
          },
          data: {
            igdbCriticScore:
              game.igdbCriticScore ??
              ratings.igdbCriticScore,

            igdbCriticCount:
              game.igdbCriticScore != null
                ? game.igdbCriticCount
                : ratings.igdbCriticCount,

            igdbCommunityScore:
              game.igdbCommunityScore ??
              ratings.igdbCommunityScore,

            igdbCommunityCount:
              game.igdbCommunityScore != null
                ? game.igdbCommunityCount
                : ratings.igdbCommunityCount,

            igdbRatingsCheckedAt: new Date(),
          },
        });

        if (newCritic) criticAdded++;
        if (newCommunity) communityAdded++;

        if (newCritic || newCommunity) {
          recovered++;

          console.log(
            `[RECOVERED] ${game.title}`,
          );

          console.log(
            `Critics: ${ratings.igdbCriticScore ?? "N/A"}`,
          );

          console.log(
            `Community: ${ratings.igdbCommunityScore ?? "N/A"}`,
          );
        } else if (
          ratings.igdbCriticScore == null &&
          ratings.igdbCommunityScore == null
        ) {
          noRatings++;
        } else {
          unchanged++;
        }
      }
    } catch (error) {
      failed++;

      console.error(
        `[API ERROR] ${game.title}`,
        error,
      );
    }

    // Avoid exceeding IGDB API rate limits.
    await new Promise((resolve) =>
      setTimeout(resolve, 500),
    );
  }

  console.log("\n================================");
  console.log("IGDB RECOVERY SUMMARY");
  console.log("================================");
  console.log(`Games processed:       ${games.length}`);
  console.log(`Games recovered:       ${recovered}`);
  console.log(`Critic scores added:   ${criticAdded}`);
  console.log(`Community scores added:${communityAdded}`);
  console.log(`Unmatched games:       ${unmatched}`);
  console.log(`Matched, no ratings:   ${noRatings}`);
  console.log(`Unchanged games:       ${unchanged}`);
  console.log(`Errors:                ${failed}`);
  console.log("================================");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
