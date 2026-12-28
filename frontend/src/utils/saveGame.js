const number = (text) => (text ? parseInt(text, 10) || null : null)

/**
 * Saves a checked game to the archive. Any step can fail. `update` notes what is done, so that
 * saving again carries on from there: no second game, and no missing photo.
 * @param {object} game  as on the review screen; `photoFile` is a photo the server does not have yet
 * @param {(done: object) => void} update  changes the game on the review screen
 */
export async function saveGame(game, api, update) {
  let id = game.backendGameId
  if (!id) {
    id = (await api.createGame({ result: game.result })).id
    update({ backendGameId: id })
  }
  if (game.photoFile) {
    await api.upload(game.photoFile, id)
    update({ photoFile: null })
  }
  await api.updateMoves(id, {
    moves: game.moves.map((m, i) => ({ ply: i + 1, san: m.san })),
    result: game.result,
    white_name: game.white,
    black_name: game.black,
    event_name: game.tournament,
    board: number(game.board),
    section: game.section || null,
    round: number(game.round),
    date: game.date || null,
  })
  await api.verifyGame(id)
}

/**
 * Deletes a game that is still being checked. It can be in the archive already: when the answer to saving it got
 * lost, or when another tab saved it. Then it stays there, and this says true.
 */
export async function discardUnlessSaved(id, api) {
  if ((await api.getGame(id))?.status === 'verified') return true
  await api.deleteGame(id)
  return false
}
