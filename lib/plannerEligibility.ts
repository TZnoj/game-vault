/** No playthrough record means not started; any copy outside backlog or on hold blocks new planning. */
export function isPlannerEligible(game: {isEndless:boolean; userGames: {status:string}[]}) {
  return !game.isEndless && game.userGames.every(copy => ['BACKLOG', 'ONHOLD'].includes(copy.status));
}
