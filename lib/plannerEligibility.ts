/** No playthrough record means not started; any non-backlog copy blocks new planning. */
export function isPlannerEligible(game: {isEndless:boolean; userGames: {status:string}[]}) {
  return !game.isEndless && game.userGames.every(copy => copy.status === 'BACKLOG');
}
