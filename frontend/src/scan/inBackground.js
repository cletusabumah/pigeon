/** Runs reconstructGame() in a web worker, because it can take a second or two on a phone. */
let worker
let lastId = 0
const waiting = new Map()

export function reconstruct(cells) {
  if (!worker) {
    worker = new Worker(new URL('./reconstruct.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, moves } }) => {
      waiting.get(id).resolve(moves)
      waiting.delete(id)
    }
    worker.onerror = () => {
      waiting.forEach(({ reject }) => reject(new Error('The moves could not be checked. Reload the page and try again.')))
      waiting.clear()
      worker = null
    }
  }
  return new Promise((resolve, reject) => {
    lastId += 1
    waiting.set(lastId, { resolve, reject })
    worker.postMessage({ id: lastId, cells })
  })
}
