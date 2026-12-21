"use server";
import { isPlannerEligible } from "@/lib/plannerEligibility";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/adminAuth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { buildRecommendedNext } from "@/lib/recommendations";
const yearSchema = z.coerce.number().int().min(2000).max(2100);
const idSchema = z.coerce.number().int().positive();
function refresh() { for (const path of ["/planner", "/goals", "/backlog", "/years", "/stats"]) revalidatePath(path); }
export async function saveGoal(form: FormData) {
  await requireAdmin();
  const year = yearSchema.parse(form.get("year"));
  const targetGames = z.coerce.number().int().min(1).max(1000).parse(form.get("targetGames"));
  const targetHours = z.coerce.number().positive().max(8760).parse(form.get("targetHours"));
  const reserve = z.coerce.number().int().min(0).max(90).parse(form.get("reserve"));
  const data = { targetGames, targetHours, reserve, lockedAt: new Date() };
  await prisma.$transaction(async tx => {
    await tx.gamePlan.upsert({where:{year},create:{year,...data},update:data});
    await tx.goalRevision.create({data:{year,targetGames,targetHours,reserve}});
  });
  refresh();
}
export async function addGame(form: FormData) {
  await requireAdmin();
  const year = yearSchema.parse(form.get("year"));
  const gameId = idSchema.parse(form.get("gameId"));
  const priority = z.enum(["MUST_PLAY","PLANNED","CONSIDERING"]).parse(form.get("priority"));
  const games = await prisma.game.findMany({include:{franchise:true,gameGenres:{include:{genre:true}},userGames:{include:{reviews:{orderBy:[{reviewDate:"desc"},{id:"desc"}]}}}}});
  const game = games.find(g=>g.id===gameId);
  if (!game || !isPlannerEligible(game)) throw new Error("Only not-started, backlog or on-hold games can be added.");
  const pool = buildRecommendedNext(games);
  const matchSnapshot = [...pool.surprisePool,...pool.lowestMatchPool].find(r=>r.game.id===gameId)?.match ?? null;
  await prisma.$transaction(async tx => {
    await tx.gamePlan.upsert({where:{year},create:{year},update:{}});
    const existing = await tx.gamePlanEntry.findUnique({where:{year_gameId:{year,gameId}}});
    if(existing && !existing.removedAt) return;
    const active=await tx.gamePlanEntry.findMany({where:{year,removedAt:null},orderBy:[{position:"asc"},{id:"asc"}]});for(const [i,row] of active.entries())if(row.position!==i+1)await tx.gamePlanEntry.update({where:{id:row.id},data:{position:i+1}});const max={_max:{position:active.length}};
    await tx.gamePlanEntry.upsert({where:{year_gameId:{year,gameId}},create:{year,gameId,priority,matchSnapshot,position:(max._max.position??0)+1},update:{removedAt:null,priority,addedAt:new Date(),position:(max._max.position??0)+1}});
  });
  refresh();
}
export async function editEntry(form: FormData) {
  await requireAdmin();
  const id = idSchema.parse(form.get("id"));
  const priority = z.enum(["MUST_PLAY","PLANNED","CONSIDERING"]).parse(form.get("priority"));
  const month = form.get("month") ? z.coerce.number().int().min(1).max(12).parse(form.get("month")) : null;
  const estimatedHours = form.get("hours") ? z.coerce.number().positive().max(8760).parse(form.get("hours")) : null;
  const notes = z.string().max(4000).parse(form.get("notes"));
  const position = z.coerce.number().int().min(0).max(100000).parse(form.get("position"));
  await prisma.$transaction(async tx=>{const e=await tx.gamePlanEntry.findUniqueOrThrow({where:{id}});const rows=await tx.gamePlanEntry.findMany({where:{year:e.year,removedAt:null,id:{not:id}},orderBy:[{position:"asc"},{id:"asc"}]});rows.splice(Math.max(0,position-1),0,e);for(const [i,row] of rows.entries())await tx.gamePlanEntry.update({where:{id:row.id},data:{position:i+1,...(row.id===id?{priority,month,estimatedHours,notes,...(e.priority==="CONSIDERING"&&priority!=="CONSIDERING"?{addedAt:new Date()}: {})}:{})}});}); refresh();
}
export async function removeEntry(form: FormData) {
  await requireAdmin(); await prisma.$transaction(async tx=>{const e=await tx.gamePlanEntry.update({where:{id:idSchema.parse(form.get("id"))},data:{removedAt:new Date()}});const rows=await tx.gamePlanEntry.findMany({where:{year:e.year,removedAt:null},orderBy:[{position:"asc"},{id:"asc"}]});for(const [i,row] of rows.entries())await tx.gamePlanEntry.update({where:{id:row.id},data:{position:i+1}});}); refresh();
}
export async function queueGame(form: FormData) {
  await requireAdmin(); const gameId=idSchema.parse(form.get("gameId"));
  if(form.get("remove")) await prisma.upcomingGame.deleteMany({where:{gameId}});
  else { const existing=await prisma.upcomingGame.findUnique({where:{gameId}}); if(!existing){const game=await prisma.game.findUnique({where:{id:gameId},include:{userGames:true}});if(!game||!isPlannerEligible(game))throw new Error("Only not-started, backlog or on-hold games can be queued.");} else if(!form.get("position")) return; const max=await prisma.upcomingGame.aggregate({_max:{position:true}}); const position=form.get("position") ? z.coerce.number().int().min(0).max(100000).parse(form.get("position")) : (max._max.position??0)+1; await prisma.upcomingGame.upsert({where:{gameId},create:{gameId,position},update:{position}}); }
  refresh();
}
export async function carryForward(form: FormData) {
 await requireAdmin(); const id=idSchema.parse(form.get('id'));
 await prisma.$transaction(async tx=>{const e=await tx.gamePlanEntry.findUniqueOrThrow({where:{id}});const year=yearSchema.parse(e.year+1);if(e.removedAt)return;await tx.gamePlan.upsert({where:{year},create:{year},update:{}});const max=await tx.gamePlanEntry.aggregate({where:{year,removedAt:null},_max:{position:true}});const existing=await tx.gamePlanEntry.findUnique({where:{year_gameId:{year,gameId:e.gameId}}});if(existing&&!existing.removedAt)throw new Error('Game already in next year');await tx.gamePlanEntry.upsert({where:{year_gameId:{year,gameId:e.gameId}},create:{year,gameId:e.gameId,priority:e.priority,estimatedHours:e.estimatedHours,notes:e.notes,matchSnapshot:e.matchSnapshot,position:(max._max.position??0)+1},update:{removedAt:null,addedAt:new Date(),priority:e.priority,month:null,estimatedHours:e.estimatedHours,notes:e.notes,position:(max._max.position??0)+1}});await tx.gamePlanEntry.update({where:{id},data:{removedAt:new Date()}});});refresh();
}
