type Ratings = { metacriticScore: number | null; igdbCriticScore: number | null; igdbCriticCount: number | null; igdbCommunityScore: number | null; igdbCommunityCount: number | null };
export function validScore(score: number | null): score is number {
  return score !== null && Number.isFinite(score) && score >= 0 && score <= 100;
}
export function getCriticRating(game: Ratings) {
  if (validScore(game.metacriticScore)) return { score: game.metacriticScore, source: "Metacritic" };
  if (validScore(game.igdbCriticScore) && (game.igdbCriticCount ?? 0) >= 3) return { score: game.igdbCriticScore, source: "IGDB Critics" };
  return null;
}
export function formatExternalRating(score: number | null, count: number | null) {
  return validScore(score) ? `${Math.round(score)}/100${count ? ` · ${count} ratings` : ""}` : "N/A";
}
