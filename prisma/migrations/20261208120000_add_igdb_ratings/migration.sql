ALTER TABLE "Game"
  ADD COLUMN "igdbCriticScore" DOUBLE PRECISION,
  ADD COLUMN "igdbCriticCount" INTEGER,
  ADD COLUMN "igdbCommunityScore" DOUBLE PRECISION,
  ADD COLUMN "igdbCommunityCount" INTEGER,
  ADD COLUMN "igdbRatingsCheckedAt" TIMESTAMP(3);
