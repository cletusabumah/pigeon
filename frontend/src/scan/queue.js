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
