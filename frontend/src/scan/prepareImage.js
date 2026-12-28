/**
 * Get a photo ready to be read: upright, a JPEG whatever the phone saved it as, and no
 * larger than the reader can use. Also says when a photo is unlikely to be read well,
 * before anyone waits for a scan that was never going to work.
 */

// Claude looks at images as 28-pixel patches, at most 4,784 of them and 2,576 pixels along
// the long edge. Larger photos are shrunk on arrival, so sending more only takes longer.
const PATCH = 28
const MAX_PATCHES = 4784
const MAX_EDGE = 2576

export function fitForReading(width, height) {
  let scale = Math.min(1, MAX_EDGE / Math.max(width, height))
  const size = () => ({ width: Math.round(width * scale), height: Math.round(height * scale) })
  const patches = ({ width: w, height: h }) => Math.ceil(w / PATCH) * Math.ceil(h / PATCH)
  scale = Math.min(scale, Math.sqrt((MAX_PATCHES * PATCH * PATCH) / (width * height)))
  while (patches(size()) > MAX_PATCHES) scale *= 0.998
  return size()
}

/**
 * Look at the photo in small tiles and judge it by the tiles with ink in them.
 * @returns {{ light: number, sharp: number }} brightness of the paper (0-255), and how much
 *   of the step from paper to ink happens within two pixels (0.6 or more in a crisp photo).
 */
export function measure({ data, width, height }) {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i += 1) gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8
  const TILE = 16
  const tiles = []
  for (let top = 1; top + TILE < height; top += TILE) {
    for (let left = 1; left + TILE < width; left += TILE) {
      let min = 255
      let max = 0
      let step = 0
      for (let y = top; y < top + TILE; y += 1) {
        for (let i = y * width + left, end = i + TILE; i < end; i += 1) {
          const v = gray[i]
          if (v < min) min = v
          if (v > max) max = v
          step = Math.max(step, Math.abs(gray[i + 1] - gray[i - 1]), Math.abs(gray[i + width] - gray[i - width]))
        }
      }
      tiles.push({ max, contrast: max - min, steep: step / Math.max(1, max - min) })
    }
  }
  const inked = tiles.sort((a, b) => b.contrast - a.contrast).slice(0, Math.ceil(tiles.length / 10))
  const typical = (key) => inked.map((t) => t[key]).sort((a, b) => a - b)[inked.length >> 1] ?? 0
  return { light: typical('max'), sharp: typical('steep') }
}

async function open(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    if (/hei[cf]/i.test(file.type + file.name)) {
      throw new Error('This browser cannot open HEIC photos. Take the photo from this page, or save it as a JPEG first.')
    }
    throw new Error('This file could not be opened as a photo.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * @param {File} file
 * @param {number} turns  quarter turns clockwise the user asked for
 * @returns {Promise<{ photo: File, warning: string|null }>}
 */
export async function prepareImage(file, turns = 0) {
  const img = await open(file) // the browser applies the camera's own rotation mark here
  const { width, height } = fitForReading(img.naturalWidth, img.naturalHeight)
  const sideways = turns % 2 === 1
  const canvas = document.createElement('canvas')
  canvas.width = sideways ? height : width
  canvas.height = sideways ? width : height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((turns * Math.PI) / 2)
  ctx.drawImage(img, -width / 2, -height / 2, width, height)

  const { light, sharp } = measure(ctx.getImageData(0, 0, canvas.width, canvas.height))
  let warning = null
  if (Math.max(width, height) < 1200) warning = 'This photo is small, so the writing may be hard to read.'
  else if (light < 90) warning = 'This photo is dark. More light will give a better reading.'
  else if (sharp < 0.4) warning = 'This photo looks blurred. A sharper one will give a better reading.'
  else if (canvas.width > canvas.height * 1.05) warning = 'Is the sheet lying on its side? Reading goes faster if you turn it upright.'

  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
  if (!blob) throw new Error('This photo is too large for this browser to handle.')
  const name = file.name.replace(/\.\w+$/, '') || 'scoresheet'
  return { photo: new File([blob], `${name}.jpg`, { type: 'image/jpeg' }), warning }
}
