CREATE TABLE "PlannerCommitmentEvent" (
 "id" SERIAL PRIMARY KEY, "year" INTEGER NOT NULL, "gameId" INTEGER NOT NULL,
 "committed" BOOLEAN NOT NULL, "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlannerCommitmentEvent_year_gameId_occurredAt_idx" ON "PlannerCommitmentEvent"("year","gameId","occurredAt");
-- Sentinel records the beginning of reliable history; no invented historical events.
INSERT INTO "PlannerCommitmentEvent" ("year","gameId","committed") VALUES (0,0,false);
INSERT INTO "PlannerCommitmentEvent" ("year","gameId","committed")
SELECT "year","gameId",true FROM "GamePlanEntry" WHERE "removedAt" IS NULL AND "priority" IN ('PLANNED','MUST_PLAY');
CREATE FUNCTION planner_record_commitment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE was_committed boolean := false; is_committed boolean := false;
BEGIN
 IF TG_OP <> 'INSERT' THEN was_committed := OLD."removedAt" IS NULL AND OLD."priority" IN ('PLANNED','MUST_PLAY'); END IF;
 IF TG_OP <> 'DELETE' THEN is_committed := NEW."removedAt" IS NULL AND NEW."priority" IN ('PLANNED','MUST_PLAY'); END IF;
 IF TG_OP = 'UPDATE' THEN
   IF OLD."year" <> NEW."year" OR OLD."gameId" <> NEW."gameId" THEN
     IF was_committed THEN INSERT INTO "PlannerCommitmentEvent" ("year","gameId","committed") VALUES (OLD."year",OLD."gameId",false); END IF;
     was_committed := false;
   END IF;
 END IF;
 IF was_committed IS DISTINCT FROM is_committed THEN
   IF TG_OP = 'DELETE' THEN INSERT INTO "PlannerCommitmentEvent" ("year","gameId","committed") VALUES (OLD."year",OLD."gameId",false);
   ELSE INSERT INTO "PlannerCommitmentEvent" ("year","gameId","committed") VALUES (NEW."year",NEW."gameId",is_committed); END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER planner_commitment_history AFTER INSERT OR UPDATE OR DELETE ON "GamePlanEntry" FOR EACH ROW EXECUTE FUNCTION planner_record_commitment();
