import { getCriticRating } from './externalRatings';
export const calendarYear = () => Number(new Intl.DateTimeFormat('en-CA',{year:'numeric',timeZone:'America/Toronto'}).format(new Date()));
export type EvalGame = Parameters<typeof getCriticRating>[0] & {id:number;title:string;hltbMain:number|null;gameGenres:{genre:{name:string}}[];userGames:{status:string;dateCompleted:Date|null;hoursPlayed:number|null;platform?:{name:string}|null}[]};
export type EvalEntry = {game:EvalGame;priority:string;month:number|null;estimatedHours:number|null;matchSnapshot:number|null};
export const estimateHours=(e:EvalEntry)=>{const h=e.estimatedHours??e.game.hltbMain;return h!=null&&h>0?h:null};
export function evaluatePlan(year:number, entries:EvalEntry[], games:EvalGame[], target:number,budget:number,reserve:number){
 const committed=entries.filter(e=>e.priority!=='CONSIDERING');
 const done=(g:EvalGame)=>g.userGames.some(u=>u.status==='COMPLETED'&&u.dateCompleted?.getUTCFullYear()===year);
 const pending=committed.filter(e=>!done(e.game));
 const sum=(es:EvalEntry[])=>es.reduce((s,e)=>s+(estimateHours(e)??0),0);
 const completed=games.flatMap(g=>g.userGames.filter(u=>u.status==='COMPLETED'&&u.dateCompleted?.getUTCFullYear()===year));
 const actual=completed.reduce((s,u)=>s+(u.hoursPlayed??0),0), capacity=budget*(1-reserve/100), remaining=Math.max(0,capacity-actual-sum(pending));
 const historical=Array.from({length:3},(_,i)=>year-i-1).filter(y=>y<calendarYear()).map(y=>{const rows=games.flatMap(g=>g.userGames.filter(u=>u.status==='COMPLETED'&&u.dateCompleted?.getUTCFullYear()===y));return {year:y,games:rows.length,hours:rows.reduce((s,u)=>s+(u.hoursPlayed??0),0)}}).filter(y=>y.games>0);
 const committedIds=new Set(committed.map(e=>e.game.id));
 const monthlyBreakdown=Array.from({length:12},(_,i)=>({plannedActual:0,unplannedActual:0,scheduled:sum(pending.filter(e=>e.month===i+1)),completedGames:[] as {title:string;hours:number|null;planned:boolean}[]}));
 for(const g of games)for(const u of g.userGames){if(u.status!=='COMPLETED'||u.dateCompleted?.getUTCFullYear()!==year)continue;const m=monthlyBreakdown[u.dateCompleted.getUTCMonth()];const planned=committedIds.has(g.id);const h=u.hoursPlayed!=null&&u.hoursPlayed>=0?u.hoursPlayed:null;if(planned)m.plannedActual+=h??0;else m.unplannedActual+=h??0;m.completedGames.push({title:g.title,hours:h,planned});}
 const monthly=monthlyBreakdown.map(m=>m.plannedActual+m.unplannedActual+m.scheduled);
 const missing=pending.filter(e=>estimateHours(e)===null).length;
 const average=(a:number[])=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const genreCounts:Record<string,number>={};for(const e of committed)for(const g of new Set(e.game.gameGenres.map(g=>g.genre.name)))genreCounts[g]=(genreCounts[g]??0)+1;
 const warnings:string[]=[];if(actual+sum(pending)>capacity)warnings.push('Known workload exceeds the planning budget.');if(missing)warnings.push(`${missing} pending games have unknown duration; feasibility is provisional.`);if(monthly.some(h=>h>capacity/12))warnings.push('At least one scheduled month exceeds the average monthly budget.');if(committed.length>=4&&Object.values(genreCounts).some(n=>n/committed.length>=.75))warnings.push('One genre appears in at least 75% of committed games.');if(historical.length&&budget>(average(historical.map(h=>h.hours))??0)*1.25)warnings.push('Annual budget exceeds recorded historical completed-playthrough hours by over 25%.');
 return {year,target,budget,reserve,capacity,actual,remaining,plannedHours:sum(committed),pendingHours:sum(pending),consideringHours:sum(entries.filter(e=>e.priority==='CONSIDERING')),missing,monthly,monthlyBreakdown,historical,genreCounts,warnings,completed:completed.length,plannedCompleted:committed.filter(e=>done(e.game)).length,committed:committed.length,match:average(committed.flatMap(e=>e.matchSnapshot===null?[]:[e.matchSnapshot])),external:average(committed.flatMap(e=>{const r=getCriticRating(e.game);return r?[r.score]:[]}))};
}
export function planFit(game:EvalGame,match:number,report:ReturnType<typeof evaluatePlan>){const h=game.hltbMain;const time=h&&h>0?(h<=report.remaining?100:Math.max(0,100*report.remaining/h)):50;const genres=game.gameGenres.map(g=>g.genre.name);const diversity=genres.length?100*(1-Math.max(...genres.map(g=>(report.genreCounts[g]??0)/Math.max(1,report.committed)))):50;const external=getCriticRating(game)?.score??50;return {score:.55*match+.25*time+.15*diversity+.05*external,reason:`${Math.round(match)}% personal match · ${h&&h>0?(h<=report.remaining?'fits remaining known budget':'exceeds remaining known budget'):'unknown duration'} · ${Math.round(diversity)}% genre novelty`};}
