/** Reads a photo of a scoresheet on this device, in the background so that the page stays quick. */
let worker
let lastId = 0
const waiting = new Map()

function startWorker() {
  worker = new Worker(new URL('./readHere.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data: { id, rows, cells, error, code } }) => {
    const { onProgress, resolve, reject } = waiting.get(id)
    if (rows) {
      onProgress(rows)
      return
    }
    waiting.delete(id)
    if (error) reject(Object.assign(new Error(error), { code }))
    else resolve(cells)
  }
  worker.onerror = () => {
    waiting.forEach(({ reject }) => reject(new Error('The reader does not work in this browser. Try a newer one.')))
    waiting.clear()
    worker = null
  }
}

async function toGray(photo) {
  const url = URL.createObjectURL(photo)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const gray = new Uint8Array(width * height)
    for (let i = 0; i < gray.length; i += 1) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8
    return { gray, width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * @param {Blob} photo  a JPEG from prepareImage()
 * @returns {Promise<Array>} one entry per move, for reconstructGame()
 */
export async function readHere(photo, { onProgress = () => {} } = {}) {
  const picture = await toGray(photo)
  if (!worker) startWorker()
  return new Promise((resolve, reject) => {
    lastId += 1
    waiting.set(lastId, { onProgress, resolve, reject })
    worker.postMessage({ id: lastId, picture }, [picture.gray.buffer])
  })
}
