/**
 * Finds the boxes of the move table in a photo of a scoresheet.
 *
 * It goes by the printed lines. Each line is followed across the page in short steps, which
 * copes with a sheet that was photographed at an angle or does not lie quite flat. Nothing
 * here depends on a particular scoresheet: which columns belong together follows from their
 * widths, and which move is in which row from the printed numbers (see sheetReader.js).
 */

const STEPS = 48 // a line is followed from one side to the other in this many steps
const TILE = 16
const LONGEST = 1700 // lines are looked for in a picture of this size, where they are 2-4 pixels thick

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]

/** How dark each pixel is compared with the paper around it: 0 is paper, 255 is black. */
export function inkMap({ gray, width, height }) {
  const across = Math.ceil(width / TILE)
  const down = Math.ceil(height / TILE)
  const paper = new Float32Array(across * down) // brightness that a fifth of each tile exceeds
  const counts = new Uint32Array(256)
  for (let ty = 0; ty < down; ty += 1) {
    for (let tx = 0; tx < across; tx += 1) {
      counts.fill(0)
      let n = 0
      for (let y = ty * TILE; y < Math.min(height, (ty + 1) * TILE); y += 1) {
        for (let x = tx * TILE; x < Math.min(width, (tx + 1) * TILE); x += 1, n += 1) counts[gray[y * width + x]] += 1
      }
      let level = 255
      for (let left = n * 0.2; left > 0 && level > 0; level -= 1) left -= counts[level]
      paper[ty * across + tx] = level + 1
    }
  }
  const even = new Float32Array(paper.length)
  for (let ty = 0; ty < down; ty += 1) {
    for (let tx = 0; tx < across; tx += 1) {
      let sum = 0
      let n = 0
      for (let y = Math.max(0, ty - 1); y <= Math.min(down - 1, ty + 1); y += 1) {
        for (let x = Math.max(0, tx - 1); x <= Math.min(across - 1, tx + 1); x += 1, n += 1) sum += paper[y * across + x]
      }
      even[ty * across + tx] = sum / n
    }
  }
  const between = (position, last) => {
    const f = Math.min(last, Math.max(0, (position + 0.5) / TILE - 0.5))
    const i = Math.min(Math.floor(f), Math.max(0, last - 1))
    return [i, Math.min(last, i + 1), f - i]
  }
  const ink = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    const [y0, y1, fy] = between(y, down - 1)
    for (let x = 0; x < width; x += 1) {
      const [x0, x1, fx] = between(x, across - 1)
      const top = even[y0 * across + x0] * (1 - fx) + even[y0 * across + x1] * fx
      const bottom = even[y1 * across + x0] * (1 - fx) + even[y1 * across + x1] * fx
      const here = top * (1 - fy) + bottom * fy
      ink[y * width + x] = Math.max(0, Math.min(255, ((here - gray[y * width + x]) / here) * 255))
    }
  }
  return ink
}

function shrink({ gray, width, height }) {
  const factor = Math.max(1, Math.max(width, height) / LONGEST)
  if (factor === 1) return { gray, width, height, factor }
  const [w, h] = [Math.floor(width / factor), Math.floor(height / factor)]
  const sums = new Float32Array(w * h)
  const counts = new Uint8Array(w * h)
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(h - 1, Math.floor(y / factor)) * w
    for (let x = 0; x < width; x += 1) {
      const i = row + Math.min(w - 1, Math.floor(x / factor))
      sums[i] += gray[y * width + x]
      counts[i] += 1
    }
  }
  return { gray: Uint8Array.from(sums, (sum, i) => sum / counts[i]), width: w, height: h, factor }
}

/** For each step across the page and each height, how much it looks like a thin dark line. */
function findRidges(ink, width, height) {
  const step = width / STEPS
  const dark = new Float32Array(STEPS * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) dark[Math.floor(x / step) * height + y] += ink[y * width + x] / (step * 255)
  }
  const REACH = 5 // a line is darker than what is this many pixels above and below it
  const ridges = new Float32Array(dark.length)
  for (let s = 0; s < STEPS; s += 1) {
    const at = (y) => dark[s * height + Math.max(0, Math.min(height - 1, y))]
    for (let y = 1; y < height - 1; y += 1) {
      const here = (at(y - 1) + 2 * at(y) + at(y + 1)) / 4
      ridges[s * height + y] = Math.max(0, here - Math.max(at(y - REACH), at(y + REACH)) * 0.8 - 0.02)
    }
  }
  return ridges
}

/** The slope most lines share: slides the steps against each other until the ridges line up. */
function commonSlope(ridges, step, height) {
  let slope = 0
  let most = 0
  const sum = new Float32Array(height)
  for (let m = -0.2; m <= 0.2001; m += 0.005) {
    sum.fill(0)
    for (let s = 0; s < STEPS; s += 1) {
      const shift = Math.round((s - STEPS / 2) * step * m)
      for (let y = Math.max(0, -shift); y < Math.min(height, height - shift); y += 1) sum[y] += ridges[s * height + y + shift]
    }
    let energy = 0
    for (let y = 1; y < height - 1; y += 1) energy += (sum[y - 1] + sum[y] + sum[y + 1]) ** 2
    if (energy > most) [most, slope] = [energy, m]
  }
  return slope
}

function peaksIn(column) {
  const peaks = []
  for (let y = 3; y < column.length - 3; y += 1) {
    const v = column[y]
    if (v < 0.07) continue
    if ([1, 2, 3].some((d) => column[y - d] > v || column[y + d] >= v)) continue
    const [a, b] = [column[y - 1], column[y + 1]]
    peaks.push({ y: y + (b - a) / (2 * Math.max(1e-6, 2 * v - a - b)), v })
  }
  return peaks
}

/**
 * Follows every thin dark line that runs roughly from left to right.
 * @returns {Array<{ys: Float32Array, from: number, to: number, hits: number, strength: number}>}
 *   the height of the line at the middle of each step (carried on straight beyond its ends),
 *   the steps where it starts and stops, in how many it was seen, and how dark it is.
 */
export function traceLines(ink, width, height) {
  const step = width / STEPS
  const ridges = findRidges(ink, width, height)
  const slope = commonSlope(ridges, step, height) * step // per step from here on

  const open = []
  const done = []
  for (let s = 0; s < STEPS; s += 1) {
    const peaks = peaksIn(ridges.subarray(s * height, (s + 1) * height))
    const pairs = []
    for (const line of open) {
      const last = line.at(-1)
      const back = line[Math.max(0, line.length - 7)]
      const own = last.s - back.s >= 3 ? (last.y - back.y) / (last.s - back.s) : slope
      const gap = s - last.s
      for (const peak of peaks) {
        const off = Math.abs(peak.y - last.y - own * gap)
        if (off < 2.5 + gap) pairs.push({ line, peak, off })
      }
    }
    for (const { line, peak } of pairs.sort((a, b) => a.off - b.off)) {
      if (peak.used || line.at(-1).s === s) continue
      peak.used = true
      line.push({ s, ...peak })
    }
    for (const peak of peaks) if (!peak.used) open.push([{ s, ...peak }])
    for (let i = open.length - 1; i >= 0; i -= 1) if (s - open[i].at(-1).s > 4) done.push(...open.splice(i, 1))
  }

  // A dark header or a blot can cut a line in two: join pieces that continue each other.
  let lines = [...done, ...open].filter((line) => line.length >= 5)
  const slopeOf = (part) => (part.length > 3 ? (part.at(-1).y - part[0].y) / (part.at(-1).s - part[0].s) : slope)
  const continues = (a, b) => {
    const gap = b[0].s - a.at(-1).s
    if (gap <= 0 || gap > 16) return false
    const guess = a.at(-1).y + ((slopeOf(a.slice(-8)) + slopeOf(b.slice(0, 8))) / 2) * gap
    return Math.abs(guess - b[0].y) < 3 + gap * 0.35
  }
  lines.sort((a, b) => a[0].s - b[0].s)
  for (let i = 0; i < lines.length; i += 1) {
    for (let next; (next = lines.find((b) => b !== lines[i] && continues(lines[i], b))); ) {
      lines[i].push(...next)
      const self = lines[i]
      lines = lines.filter((line) => line !== next)
      i = lines.indexOf(self)
    }
  }

  return lines.map((points) => {
    const ys = new Float32Array(STEPS)
    const lead = slopeOf(points.slice(0, 8))
    const tail = slopeOf(points.slice(-8))
    for (let s = 0, i = 0; s < STEPS; s += 1) {
      while (i < points.length - 1 && points[i + 1].s <= s) i += 1
      const [p, q] = [points[i], points[i + 1]]
      if (s < p.s) ys[s] = p.y - lead * (p.s - s)
      else if (!q) ys[s] = p.y + tail * (s - p.s)
      else ys[s] = p.y + ((q.y - p.y) * (s - p.s)) / (q.s - p.s)
    }
    // Handwriting that touches the line pulls single steps aside.
    const even = ys.map((_, s) => middle(ys.slice(Math.max(0, s - 2), s + 3)))
    const strength = points.reduce((sum, p) => sum + p.v, 0) / points.length
    return { ys: even, from: points[0].s, to: points.at(-1).s, hits: points.length, strength }
  })
}

/** Where a row line is at a certain x, or a column line at a certain y. */
export function lineAt(line, position, length) {
  const f = Math.max(0, Math.min(STEPS - 1.001, (position / length) * STEPS - 0.5))
  const i = Math.floor(f)
  return line.ys[i] + (line.ys[i + 1] - line.ys[i]) * (f - i)
}

/** The longest run of evenly spaced lines. Fills in a line that is missing between two others. */
function evenlySpaced(lines, smallest) {
  const sorted = lines.map((line) => ({ line, y: line.ys[STEPS >> 1], seen: line.hits / STEPS })).sort((a, b) => a.y - b.y)
  const spacings = new Set()
  sorted.forEach(({ y }, i) => sorted.slice(i + 1, i + 4).forEach((next) => spacings.add(Math.round((next.y - y) / 2) * 2)))
  let best = { score: 0 }
  for (const spacing of spacings) {
    if (spacing < smallest) continue
    // The best run that ends in each line. The spacing may change slowly down the page.
    const runs = []
    sorted.forEach(({ y, seen }, b) => {
      runs[b] = { score: seen, spacing, before: -1, missing: 0 }
      for (let a = b - 1; a >= 0 && y - sorted[a].y <= spacing * 4; a -= 1) {
        const n = Math.round((y - sorted[a].y) / runs[a].spacing)
        if (n < 1 || n > 3) continue
        const gap = (y - sorted[a].y) / n
        const change = Math.abs(gap / runs[a].spacing - 1)
        if (change > 0.17 || Math.abs(gap / spacing - 1) > 0.45) continue
        const score = runs[a].score + seen - (n - 1) * 0.6 - change * 1.5
        if (score > runs[b].score) runs[b] = { score, spacing: runs[a].spacing * 0.6 + gap * 0.4, before: a, missing: n - 1 }
      }
      if (runs[b].score > best.score) best = { score: runs[b].score, end: b, runs }
    })
  }
  const out = []
  for (let b = best.end ?? -1; b >= 0; b = best.runs[b].before) {
    const { before, missing } = best.runs[b]
    out.unshift(sorted[b].line)
    for (let k = missing; k > 0; k -= 1) {
      const share = k / (missing + 1)
      out.unshift({ ys: sorted[b].line.ys.map((y, s) => y * share + sorted[before].line.ys[s] * (1 - share)), hits: 0 })
    }
  }
  return out
}

const PAD = 0.12 // a column may leave the photo at the bottom, by up to this share of its width
const SAMPLES = 8 // points at which a column is looked at in every row
const FAINT = 0.05 // a line this much darker than its surroundings counts half
const LEAST = 0.2 // how much of a line has to be seen
const STIFF = 20 // what a bend costs. One sharp fold in the paper is fine, a zigzag is not

/**
 * Follows the lines between the columns, from row to row. A folded or curled sheet makes them
 * bend, sometimes sharply. So this compares every path down the page (dynamic programming) and
 * keeps those that are on something thin and dark in most rows and bend little.
 * @returns lines like those of traceLines(), with `ys` holding the x at each step down the page
 */
function traceColumns(ink, width, height, rows) {
  const count = rows.length - 1
  const centre = (row) => lineAt(row, width / 2, width)
  const spacing = (centre(rows[count]) - centre(rows[0])) / count
  // Places across the page are counted in units of a few pixels, to keep this fast.
  const unit = Math.max(1, Math.round(spacing / 20))
  const pad = Math.round((width * PAD) / unit)
  const wide = Math.ceil(width / unit) + 2 * pad
  const most = Math.ceil((spacing * 0.42) / unit) // sideways from one row to the next
  const turn = Math.ceil((spacing * 0.25) / unit) // and how much that may change
  const leans = 2 * most + 1
  const at = rows.map((row) => Float32Array.from({ length: wide }, (_, x) => lineAt(row, Math.max(0, Math.min(width - 1, (x - pad + 0.5) * unit)), width)))

  // How much each place looks like a thin dark line that runs down the page
  const thin = new Float32Array(wide * height)
  for (let y = 0; y < height; y += 1) {
    for (let px = 6; px < width - 6; px += 1) {
      const i = y * width + px
      const v = ((ink[i - 1] + 2 * ink[i] + ink[i + 1]) / 4 - Math.max(ink[i - 5], ink[i + 5]) * 0.8) / 255
      if (v <= 0) continue
      // Handwriting is darker than a thin printed line, but should not count for much more.
      const k = y * wide + pad + Math.floor(px / unit)
      thin[k] = Math.max(thin[k], v / (v + FAINT))
    }
  }
  // How likely a line is that starts at x at the top of a row and leans that much. It should be
  // there all the way down the row, which hardly any stroke of a pen is.
  const worth = rows.slice(0, -1).map((_, r) => {
    const dark = new Float32Array(wide * leans)
    for (let x = 0; x < wide; x += 1) {
      const [top, high] = [at[r][x], at[r + 1][x] - at[r][x]]
      for (let k = 0; k < SAMPLES; k += 1) {
        const share = 0.12 + (0.76 * (k + 0.5)) / SAMPLES
        const y = Math.round(top + high * share)
        if (y < 0 || y >= height) continue
        for (let lean = 0; lean < leans; lean += 1) {
          const place = Math.round(x + (lean - most) * share)
          if (place >= 0 && place < wide) dark[x * leans + lean] += thin[y * wide + place] / SAMPLES
        }
      }
    }
    return dark.map((v) => v * v)
  })
  const bend = Float32Array.from({ length: turn + 1 }, (_, d) => STIFF * ((d * unit) / spacing) ** 2)

  // The best path to each piece from above or from below, itself included, and the lean before it
  const pass = (fromAbove) => {
    const score = worth.map((w) => w.slice())
    const before = worth.map((w) => new Int16Array(w.length))
    for (let n = 1; n < count; n += 1) {
      const r = fromAbove ? n : count - 1 - n
      const last = score[fromAbove ? r - 1 : r + 1]
      for (let x = 0; x < wide; x += 1) {
        for (let lean = 0; lean < leans; lean += 1) {
          let best = -1e9
          let choice = lean
          const to = Math.min(leans - 1, lean + turn)
          for (let other = Math.max(0, lean - turn); other <= to; other += 1) {
            const place = fromAbove ? x - other + most : x + lean - most
            if (place < 0 || place >= wide) continue
            const total = last[place * leans + other] - bend[other > lean ? other - lean : lean - other]
            if (total > best) {
              best = total
              choice = other
            }
          }
          score[r][x * leans + lean] += best
          before[r][x * leans + lean] = choice
        }
      }
    }
    return { score, before }
  }

  const m = count >> 1
  const lines = []
  /** Takes the best paths that keep clear of each other, and says whether there were any. */
  const takeLines = () => {
    const down = pass(true)
    const up = pass(false)
    // The best path through each place in the middle row
    const paths = Array.from({ length: wide }, (_, x) => {
      let best = { total: -Infinity }
      for (let i = x * leans; i < (x + 1) * leans; i += 1) {
        const total = down.score[m][i] + up.score[m][i] - worth[m][i]
        if (total > best.total) best = { total, x, lean: i - x * leans }
      }
      return best
    })
    const found = []
    for (const { total, x, lean } of paths.sort((a, b) => b.total - a.total)) {
      if (total < count * LEAST) break
      const xs = [] // at the top of each row, and at the bottom of the last one
      const leaning = []
      for (let r = m, place = x, l = lean; r >= 0; r -= 1) {
        ;[xs[r], leaning[r]] = [place, l]
        l = down.before[r][place * leans + l]
        place -= l - most
      }
      for (let r = m; r < count; r += 1) {
        xs[r + 1] = xs[r] + leaning[r] - most
        if (r < count - 1) leaning[r + 1] = up.before[r][xs[r] * leans + leaning[r]]
      }
      if (found.some((line) => line.xs.some((other, r) => Math.abs(other - xs[r]) * unit < spacing * 0.3))) continue
      const seen = leaning.map((l, r) => worth[r][xs[r] * leans + l])
      if (seen.reduce((sum, v) => sum + v, 0) > count * LEAST) found.push({ xs, seen })
    }
    // The next ones must not run along these.
    const near = Math.round((spacing * 0.2) / unit)
    for (const { xs } of found) {
      for (let r = 0; r < count; r += 1) {
        const centre = (xs[r] + xs[r + 1]) >> 1
        worth[r].fill(-1, Math.max(0, centre - near) * leans, Math.max(0, Math.min(wide, centre + near + 1)) * leans)
      }
    }
    lines.push(...found)
    return found.length > 0
  }
  for (let round = 0; round < 4 && takeLines(); round += 1);

  return lines.map(({ xs, seen }) => {
    const heights = xs.map((x, r) => at[r][Math.max(0, Math.min(wide - 1, x))])
    const ys = Float32Array.from({ length: STEPS }, (_, s) => {
      const y = ((s + 0.5) / STEPS) * height
      let r = 0
      while (r < count - 1 && heights[r + 1] < y) r += 1
      const x = xs[r] + ((xs[r + 1] - xs[r]) * (y - heights[r])) / (heights[r + 1] - heights[r])
      return (x - pad + 0.5) * unit
    })
    return { ys, strength: seen.reduce((sum, v) => sum + Math.max(0, v), 0) / count }
  })
}

/**
 * Picks the column lines that enclose pairs of equally wide boxes: White's and Black's. Some
 * sheets have a narrower column for the clock time between the two.
 */
function pairColumns(columns, spacing, width) {
  const strongest = columns.map((c) => c.strength).sort((a, b) => b - a)
  const typical = middle(strongest.slice(0, 5))
  const lines = columns
    .filter((c) => c.strength > typical * 0.5)
    .map((line) => ({ line, x: line.ys[STEPS >> 1], weight: Math.min(1, line.strength / typical) }))
    .sort((a, b) => a.x - b.x)
  const wide = (from, to) => lines[to].x - lines[from].x
  // Lines that a box would run across. A faint one is probably just handwriting.
  const crossed = (from, to) => lines.slice(from + 1, to).reduce((sum, l) => sum + l.weight ** 3, 0)

  // Each pair is four lines: left and right of White's box, left and right of Black's.
  const pairs = []
  for (let a = 0; a < lines.length; a += 1) {
    for (let b = a + 1; b < lines.length; b += 1) {
      const white = wide(a, b)
      if (white < spacing * 2) continue
      for (let c = b; c < lines.length && wide(b, c) < white * 0.75; c += 1) {
        for (let d = c + 1; d < lines.length; d += 1) {
          const black = wide(c, d)
          const uneven = Math.abs(Math.log(white / black))
          if (black < spacing * 2 || uneven > (b === c ? 0.4 : 0.2)) continue
          const ignored = crossed(a, b) + crossed(b, c) + crossed(c, d)
          const weak = [a, b, c, d].reduce((sum, i) => sum + 1 - lines[i].weight, 0)
          const score = (white + black) / width - ignored * 0.4 - weak * 0.15 - uneven * 0.5 - (b === c ? 0 : 0.05)
          pairs.push({ a, b, c, d, size: white + black, score })
        }
      }
    }
  }
  // Side by side, of about the same size, and together covering as much of the page as possible.
  let best = { score: 0, set: [] }
  const extend = (set, score) => {
    if (score > best.score) best = { score, set }
    for (const pair of pairs) {
      if (pair.score <= 0) continue
      if (set.length && (pair.a < set.at(-1).d || Math.abs(Math.log(pair.size / set[0].size)) > 0.25)) continue
      extend([...set, pair], score + pair.score)
    }
  }
  extend([], 0)

  return best.set.map(({ a, b, c, d }) => {
    const before = lines.slice(0, a).findLast((l) => l.weight > 0.65)
    const gap = before ? lines[a].x - before.x : 0
    const ownColumn = gap > spacing * 0.5 && gap < wide(a, b) * 0.55
    return {
      numbers: ownColumn ? [before.line, lines[a].line] : null,
      white: [lines[a].line, lines[b].line],
      black: [lines[c].line, lines[d].line],
    }
  })
}

const STRIP = 0.22 // share of a box's height to show above and below it, because players write over the lines

/** The left and right end of a box, or of the part of it between `from` and `to`. */
function sidesOf({ width, height }, top, bottom, [left, right], { from = 0, to = 1 }) {
  const y = (lineAt(top, width / 2, width) + lineAt(bottom, width / 2, width)) / 2
  const [start, end] = [lineAt(left, y, height), lineAt(right, y, height)]
  return [start + (end - start) * (from - 0.02), start + (end - start) * (to + 0.02)]
}

/**
 * Cuts out one box as a small upright picture, sampled between its four lines.
 * @param {[object, object]} columns  the column lines left and right of the box
 * @param {object} [options]  from and to: which part of the width; strip: share of the
 *   height to add above and below; lower: how far to move down, as a share of the height
 */
export function cutBox(picture, top, bottom, columns, options = {}) {
  const { gray, width, height } = picture
  const { strip = STRIP, lower = 0, tall = 48, widest = 288 } = options
  const [x0, x1] = sidesOf(picture, top, bottom, columns, options)
  const xMiddle = (x0 + x1) / 2
  const high = Math.max(4, lineAt(bottom, xMiddle, width) - lineAt(top, xMiddle, width))
  const wide = Math.max(16, Math.min(widest, Math.round(((x1 - x0) / (high * (1 + 2 * strip))) * tall)))
  const data = new Uint8Array(wide * tall)
  for (let i = 0; i < wide; i += 1) {
    const xc = x0 + ((i + 0.5) / wide) * (x1 - x0)
    const [t, b] = [lineAt(top, xc, width), lineAt(bottom, xc, width)]
    for (let j = 0; j < tall; j += 1) {
      let sum = 0
      for (let q = 0; q < 4; q += 1) {
        // four samples per pixel, because the picture usually gets smaller
        const px = xc + (((q % 2) - 0.5) / 2) * ((x1 - x0) / wide) - 0.5
        const share = ((j + ((q >> 1) + 0.5) / 2) / tall) * (1 + 2 * strip) - strip + lower
        const x = Math.max(0, Math.min(width - 1.01, px))
        const yy = Math.max(0, Math.min(height - 1.01, t + share * (b - t) - 0.5))
        const k = Math.floor(yy) * width + Math.floor(x)
        const [fx, fy] = [x % 1, yy % 1]
        sum += (gray[k] * (1 - fx) + gray[k + 1] * fx) * (1 - fy) + (gray[k + width] * (1 - fx) + gray[k + width + 1] * fx) * fy
      }
      data[j * wide + i] = sum / 4
    }
  }
  return { data, width: wide, height: tall }
}

/**
 * Where a box is in the photo, to show it next to the move: left, top, width and height as
 * shares of the photo's, and its shape (width divided by height). Arguments as for cutBox().
 */
export function placeOf(picture, top, bottom, columns, options = {}) {
  const { width, height } = picture
  const { strip = STRIP, lower = 0 } = options
  const sides = sidesOf(picture, top, bottom, columns, options)
  const [above, below] = [Math.min(...sides.map((x) => lineAt(top, x, width))), Math.max(...sides.map((x) => lineAt(bottom, x, width)))]
  const y = above + (below - above) * (lower - strip)
  const [wide, high] = [sides[1] - sides[0], (below - above) * (1 + 2 * strip)]
  return { left: sides[0] / width, top: y / height, width: wide / width, height: high / height, shape: wide / high }
}

/** Whether something is printed in most rows of a column. A faint line in the margin can look like one. */
function hasNumbers(picture, rows, column) {
  let inked = 0
  for (let r = 0; r < rows.length - 1; r += 1) {
    const { data } = cutBox(picture, rows[r], rows[r + 1], column, { from: 0.1, to: 0.9, strip: -0.15, tall: 24 })
    const paper = [...data].sort((a, b) => a - b)[Math.floor(data.length * 0.8)]
    if (data.filter((v) => v < paper * 0.75).length > data.length * 0.02) inked += 1
  }
  return inked > (rows.length - 1) * 0.5
}

/** Where the printed move numbers end inside White's boxes, as a share of their width. */
function numbersEnd(picture, rows, white) {
  const PARTS = 60
  const inked = new Uint16Array(PARTS)
  for (let r = 0; r < rows.length - 1; r += 1) {
    const box = cutBox(picture, rows[r], rows[r + 1], white, { strip: -0.12, tall: 24 })
    const paper = [...box.data].sort((a, b) => a - b)[Math.floor(box.data.length * 0.8)]
    for (let part = 0; part < PARTS; part += 1) {
      const start = Math.floor((part * box.width) / PARTS)
      const end = Math.max(start + 1, Math.floor(((part + 1) * box.width) / PARTS))
      let dark = 0
      for (let x = start; x < end; x += 1) for (let y = 0; y < box.height; y += 1) if (box.data[y * box.width + x] < paper * 0.72) dark += 1
      if (dark >= 2) inked[part] += 1
    }
  }
  // Printed numbers are in the same place in every row, which handwriting never is.
  const share = (part) => inked[part] / (rows.length - 1)
  let part = 3
  while (part < PARTS * 0.25 && share(part) < 0.5) part += 1
  if (share(part) < 0.5) return 0
  while (part < PARTS * 0.4 && Math.max(share(part), share(part + 1)) > 0.4) part += 1
  return (part + 1) / PARTS
}

/**
 * @param {{gray: Uint8Array, width: number, height: number}} picture
 * @returns {{ rows: Array, blocks: Array<{numbers: Array|null, numbersEnd: number, white: Array, black: Array}> } | null}
 *   rows: the lines between the rows, from top to bottom (one more than there are rows).
 *   blocks: for each set of columns, left to right, the lines around White's and Black's
 *   boxes and around the printed numbers. Without a column of their own, the numbers are in
 *   White's boxes, up to the share `numbersEnd` of their width.
 */
export function findTable(picture) {
  const { width, height, factor, ...small } = shrink(picture)
  const ink = inkMap({ ...small, width, height })
  const rows = evenlySpaced(traceLines(ink, width, height).filter((l) => l.hits >= STEPS / 4), height / 110)
  if (rows.length < 8) return null

  const [top, bottom] = [middle(rows[0].ys), middle(rows.at(-1).ys)]
  const columns = traceColumns(ink, width, height, rows)
  if (columns.length < 3) return null
  const blocks = pairColumns(columns, (bottom - top) / (rows.length - 1), width)
  if (!blocks.length) return null

  // Back to the size of the photo, so that the boxes are cut out as sharp as they are.
  for (const line of new Set([...rows, ...blocks.flatMap((b) => [...(b.numbers ?? []), ...b.white, ...b.black])])) {
    line.ys = line.ys.map((y) => y * factor)
  }
  return {
    rows,
    blocks: blocks.map(({ numbers, ...boxes }) => {
      if (numbers && hasNumbers(picture, rows, numbers)) return { ...boxes, numbers, numbersEnd: 0 }
      return { ...boxes, numbers: null, numbersEnd: numbersEnd(picture, rows, boxes.white) }
    }),
  }
}
