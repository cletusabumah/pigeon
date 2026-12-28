/** An id for something new. It begins with the time. */
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

/** When something with an id from newId() was made. */
export const madeAt = (id) => parseInt(id.slice(0, 8), 36)

/**
 * The id that the server uses for something from this browser. It is worked out from the one here,
 * so every tab and every new try gets the same one, and the server can tell that it is the same thing.
 */
export function serverIdOf(id) {
  if (id.includes('-')) return id // it came from the server
  const hex = Array.from(id.padEnd(16, '0'), (c) => c.charCodeAt(0).toString(16)).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}
