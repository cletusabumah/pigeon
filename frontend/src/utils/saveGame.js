/**
 * Saving and discarding a game that is in Review. On GitHub Pages, everything is in this `browser`.
 * With a `server`, the archive is there, and this browser keeps the game until it is saved.
 */
import { gameToPgn } from './chessMoves.js'
import { sansOf } from './games.js'
import { serverIdOf } from './ids.js'

/** Another tab was faster, so what this one shows is not up to date. */
export const changedElsewhere = () =>
  Object.assign(new Error('This game was just changed, saved or discarded in another tab.'), { status: 409 })

/** Whether it is certain that nothing was saved. Without an answer from the server, it is not. */
export const wasRefused = ({ status }) => status >= 400 && status < 500

const number = (text) => (text ? parseInt(text, 10) || null : null)

/** What the archive keeps of a game. */
const sheetOf = (game) => ({
  moves: game.moves.map((m) => m.san),
  result: game.result,
  white_name: game.white?.trim() || null,
  black_name: game.black?.trim() || null,
  event_name: game.tournament?.trim() || null,
  section: game.section?.trim() || null,
  round: number(game.round),
  board: number(game.board),
  date: game.date || null,
})

/** The id of a game on the server. Earlier versions let the server choose it, and noted that. */
const idOnServer = (game) => game.serverId ?? serverIdOf(game.id)

/** The names, dates and moves of a PGN, to tell whether two are the same. The place is only known to the server. */
const contentOf = (pgn) => {
  const headers = pgn.split('\n').filter((line) => line.startsWith('[') && !line.startsWith('[Site '))
  return [...headers.map((line) => line.trim()).sort(), ...sansOf(pgn)].join('\n')
}

/** Whether the archive has exactly this game, although the server did not say so when it was sent. */
export async function hasArrived(game, { server }) {
  if (!server || !game.sent) return false
  const there = await server.getGame(idOnServer(game)).catch(() => null)
  if (there?.status !== 'verified') return false
  const { white_name: white, black_name: black, event_name: tournament, ...sheet } = sheetOf(game)
  return contentOf(there.pgn) === contentOf(gameToPgn({ ...sheet, white, black, tournament, moves: game.moves }))
}

/** `versions` of the game are those that this tab knows. If another tab has corrected it since, that must not get lost. */
export async function saveGame(game, { browser, server }) {
  const { draftId, versions } = game
  if (!server) return browser.archiveGame(game.id, sheetOf(game), draftId && versions)
  // If the answer gets lost, the next start asks the server whether it has the game. If this cannot be noted, never mind.
  const note = (sent) => browser.markSent(draftId, versions, sent).catch(() => true)
  if (draftId && !(await note(true))) throw changedElsewhere()
  // Other devices show a game that the server has read, too. But if it was sent from here before, it may be this one that is saved.
  const unsavedOnly = Boolean(game.remote && !game.sent)
  try {
    await server.archiveGame(idOnServer(game), sheetOf(game), { photo: game.photoFile, unsavedOnly })
  } catch (error) {
    if (!(await hasArrived({ ...game, sent: true }, { server }))) {
      if (draftId && !game.sent && wasRefused(error)) await note(false)
      throw error
    }
  }
  // It is saved now, whatever happens to the copy here. The next start would clear that away too.
  if (draftId) await browser.deleteGame(draftId, versions).catch(() => {})
}

/** @returns {Promise<boolean>} whether the game is in the archive already. Then it stays there. */
export async function discardGame(game, { browser, server }) {
  if (!server) return game.draftId ? browser.discardGame(game.draftId) : false
  const copy = game.draftId ? await browser.getGame(game.draftId) : game
  // The server knows nothing of a game that was never sent there, and need not even be running.
  const known = !copy || copy.remote || copy.sent || game.serverId
  const saved = known ? await server.discardGame(idOnServer(game)) : false
  if (game.draftId) await browser.deleteGame(game.draftId)
  return saved
}
