import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { enrichSingleGame } from "@/lib/enrichGame";

async function main() {
  const title = process.argv.slice(2).join(" ").trim();
  if (!title) throw new Error("Provide the exact game title");
  const games = await prisma.game.findMany({ where: { title: { equals: title, mode: "insensitive" } } });
  if (games.length !== 1) throw new Error(`Expected one game, found ${games.length}`);
  await enrichSingleGame(games[0].id, true);
  const result = await prisma.game.findUnique({ where: { id: games[0].id }, select: { title: true, metacriticScore: true, hltbMain: true, hltbMainExtra: true, hltbCompletionist: true, igdbCriticScore: true, igdbCommunityScore: true } });
  console.log(result);
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
