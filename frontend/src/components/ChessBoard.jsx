import { squaresOf } from '../utils/position'
import { PIECES } from './pieces'

const NAMES = Array.from({ length: 64 }, (_, i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)))
const column = (square) => square.charCodeAt(0)
const row = (square) => Number(square[1])

/**
 * A position. Without a `label` it is only decoration. `move` marks the squares of the last move. `slide` is where a piece should be seen
 * coming from and going to, which is the other way round when someone steps back.
 */
export default function ChessBoard({ fen, label, flipped = false, mini = false, move, slide }) {
  const board = squaresOf(fen).map((piece, i) => ({ name: NAMES[i], piece, light: (i + Math.floor(i / 8)) % 2 === 0 }))
  if (flipped) board.reverse()
  const side = flipped ? -1 : 1
  const from = slide && {
    '--from-x': `${side * (column(slide.from) - column(slide.to)) * 100}%`,
    '--from-y': `${side * (row(slide.to) - row(slide.from)) * 100}%`,
  }

  return (
    <div className={`board${mini ? ' mini' : ''}`} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {board.map(({ name, piece, light }, i) => {
        const marked = move && (name === move.from || name === move.to)
        const slides = slide?.to === name
        return (
          <div key={name} className={`square ${light ? 'light' : 'dark'}${marked ? ' marked' : ''}`}>
            {!mini && i % 8 === 0 && <span className="rank">{name[1]}</span>}
            {!mini && i >= 56 && <span className="file">{name[0]}</span>}
            {piece && (
              <img
                key={slides ? `${fen}/${slide.from}` : piece}
                className={slides ? 'sliding' : undefined}
                style={slides ? from : undefined}
                src={PIECES[piece]}
                alt=""
                draggable="false"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
