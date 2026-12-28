export const isWaiting = (photo) => photo.status === 'pending' || photo.status === 'failed'

/**
 * Reads photos one after the other. People turn or remove photos while others are being read, so
 * each one is looked up again when it is its turn.
 * @param {string[]} ids
 * @param {(id: string) => object | undefined} find  the photo as it is now, if it is still there
 * @param {(photo: object) => Promise<boolean>} read  tells whether it worked
 * @returns {Promise<number>} how many were read
 */
export async function readInTurn(ids, find, read) {
  let count = 0
  for (const id of ids) {
    const photo = find(id)
    if (photo && isWaiting(photo) && (await read(photo))) count += 1
  }
  return count
}

/**
 * A phone that is held flat over a sheet often does not know which way is up, and saves the photo
 * turned. So if there is no game to be seen, this tries the other ways round.
 * @param {number} turns  quarter turns clockwise, to begin with
 * @param {(turns: number) => Promise<object>} read
 * @returns {Promise<{ game: object, turns: number }>}
 */
export async function readAnyWayUp(turns, read) {
  let first
  for (const more of [0, 1, 3, 2]) {
    const tried = (turns + more) % 4
    try {
      return { game: await read(tried), turns: tried }
    } catch (error) {
      if (!first && error.code !== 'unreadable') throw error
      first ??= error
    }
  }
  throw first
}
