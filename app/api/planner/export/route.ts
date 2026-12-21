import { getPlannerHistory } from '@/lib/plannerHistory';
import { prisma } from '@/lib/prisma';
import { getIsAdmin } from '@/lib/adminAuth';
import { calendarYear, evaluatePlan, planFit } from '@/lib/plannerEvaluation';
import { isPlannerEligible } from '@/lib/plannerEligibility';
import { buildRecommendedNext } from '@/lib/recommendations';
import { getCriticRating } from '@/lib/externalRatings';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  if (!(await getIsAdmin())) return new Response('Unauthorized', {status:403,headers:{'Cache-Control':'private, no-store'}});
  const raw = new URL(request.url).searchParams.get('year');
  const year = raw === null ? calendarYear() : Number(raw);
  if (!Number.isInteger(year)||year<2000||year>2100) return new Response('Invalid year',{status:400});
  const [plan,games,queue] = await Promise.all([
    prisma.gamePlan.findUnique({where:{year},include:{entries:{orderBy:[{position:'asc'},{id:'asc'}]},revisions:{orderBy:{id:'asc'}}}}),
    prisma.game.findMany({orderBy:{title:'asc'},include:{franchise:true,gameGenres:{include:{genre:true}},gamePlatforms:{include:{platform:true}},userGames:{include:{platform:true,reviews:{orderBy:[{reviewDate:'desc'},{id:'desc'}]}}}}}),
    prisma.upcomingGame.findMany({orderBy:[{position:'asc'},{gameId:'asc'}]})
  ]);
  const byId = new Map(games.map(g=>[g.id,g]));
  const allEntries=(plan?.entries??[]).flatMap(e=>{const game=byId.get(e.gameId);return game?[{...e,game}]:[]});
  const entries=allEntries.filter(e=>!e.removedAt);
  const commitmentHistory=await getPlannerHistory(year);
  const evaluation=evaluatePlan(year,allEntries,games,plan?.targetGames??20,plan?.targetHours??500,plan?.reserve??20,commitmentHistory);
  const pool=buildRecommendedNext(games);
  const matches=new Map([...pool.rankedPool,...pool.surprisePool,...pool.lowestMatchPool].map(r=>[r.game.id,r.match]));
  const suggestions=pool.rankedPool.filter(r=>!entries.some(e=>e.gameId===r.game.id)&&isPlannerEligible(byId.get(r.game.id)!)).map(r=>({gameId:r.game.id,title:r.game.title,match:r.match,...planFit(byId.get(r.game.id)!,r.match,evaluation)})).sort((a,b)=>b.score-a.score).slice(0,5);
  const library=games.map(g=>({id:g.id,title:g.title,releaseDate:g.releaseDate,franchise:g.franchise?.name??null,genres:g.gameGenres.map(x=>x.genre.name),platforms:g.gamePlatforms.map(x=>x.platform.name),isEndless:g.isEndless,hltbMain:g.hltbMain,hltbMainExtra:g.hltbMainExtra,hltbCompletionist:g.hltbCompletionist,metacriticScore:g.metacriticScore,igdbCriticScore:g.igdbCriticScore,igdbCriticCount:g.igdbCriticCount,igdbCommunityScore:g.igdbCommunityScore,igdbCommunityCount:g.igdbCommunityCount,externalRating:getCriticRating(g),recommendationMatch:matches.get(g.id)??null,eligible:isPlannerEligible(g),playthroughs:g.userGames.map(u=>({id:u.id,platform:u.platform?.name??null,status:u.status,dateStarted:u.dateStarted,dateCompleted:u.dateCompleted,hoursPlayed:u.hoursPlayed,reviews:u.reviews.map(r=>({reviewDate:r.reviewDate,overallRating:r.overallRating,gameplayRating:r.gameplayRating,storyRating:r.storyRating,artRating:r.artRating,musicRating:r.musicRating,notes:r.notes}))}))}));
  const annual=new Map<number,{games:number;knownHours:number;unknownHours:number}>();
  for(const g of games) for(const u of g.userGames) if(u.status==='COMPLETED'&&u.dateCompleted){const y=u.dateCompleted.getUTCFullYear();const a=annual.get(y)??{games:0,knownHours:0,unknownHours:0};a.games++;if(u.hoursPlayed!=null&&u.hoursPlayed>=0)a.knownHours+=u.hoursPlayed;else a.unknownHours++;annual.set(y,a);}
  const payload={schemaVersion:2,commitmentHistory,exportedAt:new Date().toISOString(),year,evaluationInstructions:'Evaluate this partial annual gaming plan without penalizing unallocated slots. Use reviews and history to assess personal fit, workload, variety, order, sequel readiness where known, and suggest eligible unfinished games only. Distinguish missing data from zero; do not invent ratings or playtimes. Match percentages are not predicted ratings. Hours are attributed to completion month, not session dates.',goal:{targetGames:plan?.targetGames??20,targetHours:plan?.targetHours??500,reserve:plan?.reserve??20,lockedAt:plan?.lockedAt??null,revisions:plan?.revisions??[]},planEntries:(plan?.entries??[]).map(e=>({...e,title:byId.get(e.gameId)?.title??null})),upNext:queue.map(q=>({...q,title:byId.get(q.gameId)?.title??null})),evaluation,historicalAnnualStats:[...annual].sort((a,b)=>a[0]-b[0]).map(([year,stats])=>({year,...stats})),suggestedAdditions:suggestions,unfinishedBacklogIds:library.filter(g=>g.eligible).map(g=>g.id),library};
  return new Response(JSON.stringify(payload,null,2),{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="game-vault-plan-${year}.json"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
