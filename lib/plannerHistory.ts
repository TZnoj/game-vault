import { prisma } from './prisma';
import type { CommitmentEvent } from './plannerEvaluation';
export async function getPlannerHistory(year:number) {
 return prisma.$queryRaw<CommitmentEvent[]>`SELECT "id", "year", "gameId", "committed", "occurredAt" FROM "PlannerCommitmentEvent" WHERE "year" = ${year} OR "year" = 0 ORDER BY "occurredAt", "id"`;
}
