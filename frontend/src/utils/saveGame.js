/**
 * Saving and discarding a game that is in Review. On GitHub Pages, everything is in this `browser`.
 * With a `server`, the archive is there, and this browser keeps the game until it is saved.
 */
import { gameToPgn } from './chessMoves.js'
import { sansOf } from './games.js'
import { serverIdOf } from './ids.js'

/** Another tab was faster, so what this one shows is not up to date. */
export const changedElsewhere = () => new Error('This game was just changed, saved or discarded in another tab.')

const number = (text) => Math.max(parseInt(text, 10), 0) || null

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

/**
 * Every correction gives a draft a new version, so that tabs notice what others have changed. A tab with an earlier
 * version of Pigeon does not do that. There, the contents tell. (The ink is what the reader saw, and never changes.)
 */
export const versionOf = (draft) => draft.version ?? JSON.stringify(draft, (key, value) => (key === 'ink' ? undefined : value))

/**
 * What a tab knows of a game in this browser: its latest `draft`, all `versions` that it has seen or made, and what was
 * `sent` to the server. A tab only changes, saves or deletes what it knows, so nothing from another tab gets lost.
 * This adds what the tab has just seen. It gives back the same object if there was nothing new.
 */
export function learn(known, { draft, sent = [] }) {
  const version = versionOf(draft)
  const isNew = !known.versions.includes(version)
  const news = sent.filter((content) => !known.sent.includes(content))
  if (!isNew && !news.length) return known
  return { draft: isNew ? draft : known.draft, versions: [...known.versions, version], sent: [...known.sent, ...news] }
}

/** The id of a game on the server. Earlier versions let the server choose it, and noted that. */
const idOnServer = (game) => game.serverId ?? serverIdOf(game.id)

/** The names, dates and moves in a PGN, to tell whether two are the same. The place is only known to the server. */
const summary = (pgn) => {
  const headers = pgn.split('\n').filter((line) => line.startsWith('[') && !line.startsWith('[Site '))
  return [...headers.map((line) => line.trim()).sort(), ...sansOf(pgn)].join('\n')
}

/** The same for a game in Review, as it is once it is saved. */
export const contentOf = (game) => {
  const { white_name: white, black_name: black, event_name: tournament, ...sheet } = sheetOf(game)
  return summary(gameToPgn({ ...sheet, white, black, tournament, moves: game.moves }))
}

/** The PGN of this game in the archive. Nothing if it is not saved there. Fails if the server does not answer. */
async function pgnInArchive(game, server) {
  try {
    const there = await server.getGame(idOnServer(game))
    return there.status === 'verified' ? there.pgn : null
  } catch (error) {
    if (error.status === 404) return null
    throw error
  }
}

/** Whether the archive has exactly this game, although the server did not say so when it was sent. */
export async function hasArrived(game, { server }) {
  const pgn = await pgnInArchive(game, server).catch(() => null)
  return Boolean(pgn) && summary(pgn) === contentOf(game)
}

/** Whether the archive has some version of this game that was `sent` from here. Without an answer, it may have. */
export async function isFromHere(game, { sent }, { server }) {
  if (!sent.length) return false
  return pgnInArchive(game, server).then((pgn) => Boolean(pgn) && sent.includes(summary(pgn)), () => true)
}

/** `known` is what this tab knows of the game, with its content among what was `sent`. */
export async function saveGame(game, { browser, server }) {
  const { draftId, known } = game
  if (!server) return browser.archiveGame(game.id, sheetOf(game), draftId && known)
  // If the answer gets lost, this tells later whether the archive has the game from here. If it cannot be noted, never mind.
  const sent = draftId ? await browser.noteSent(draftId, known).catch(() => known.sent) : known.sent
  if (!sent) throw changedElsewhere()
  const send = (options) => server.archiveGame(idOnServer(game), sheetOf(game), { photo: game.photoFile, ...options })
  try {
    await send({ unsavedOnly: Boolean(game.remote) })
  } catch (error) {
    // Maybe it has arrived, or an earlier version from here has. Then this one takes its place.
    const pgn = await pgnInArchive(game, server).catch(() => null)
    if (!pgn || !sent.includes(summary(pgn))) throw error
    if (summary(pgn) !== contentOf(game)) await send({ replaces: pgn })
  }
  // It is saved now, whatever happens to the copy here. The next start would clear that away too.
  if (draftId) await browser.deleteGame(draftId, known).catch(() => {})
}

/** @returns {Promise<boolean>} whether the game is in the archive already. Then it stays there. */
export async function discardGame(game, { browser, server }) {
  if (!server) return game.draftId ? browser.discardGame(game.draftId) : false
  const copy = game.draftId ? await browser.getGame(game.draftId) : { ...game, ...game.known }
  // The server knows nothing of a game that was never sent there, and need not even be running.
  const isThere = !copy || copy.remote || copy.sent?.length || game.serverId
  const saved = isThere ? await server.discardGame(idOnServer(game)) : false
  if (game.draftId) await browser.deleteGame(game.draftId)
  return saved
}
