import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import Icon from './Icon'

/** Without the parts that people leave out when they write or type a move. */
const bare = (san) => san.trim().replace(/0/g, 'O').replace(/[x=+#]/g, '')

/** What was read, and what to do about it. */
function Explanation({ move }) {
  // The reader on this device gives odds, not a text, so what it "read" is only its first guess.
  const corrected = move.status === 'fixed' || (move.ink && bare(move.raw) !== bare(move.san))
  const { illegal } = move
  if (move.locked) return 'You confirmed this move.'
  if (move.status === 'pending') return 'This move is checked once the red one above it is settled.'
  if (move.missing) return 'A move seems to be missing from the sheet here. What was played?'
  if (!move.raw) return 'This box is empty or could not be read. What was played?'

  const say = (verdict, todo) => (
    <>
      Reads as “{move.raw}”
      {illegal && (
        <>
          {' '}
          (<em className="illegal">illegal</em>)
        </>
      )}
      {verdict}
      {todo && <br />}
      {todo}
    </>
  )
  if (move.status === 'problem') return say(illegal ? '.' : ', but that does not settle it.', 'Which move is on the sheet?')
  if (corrected && move.ink && move.status === 'unsure') return say(illegal ? `. ${move.san} seems likely.` : `, but ${move.san} seems more likely here.`, 'Compare it with the photo.')
  if (corrected) return say(`${illegal ? '.' : ', but'} ${move.san} is what fits the rest of the game.`)
  if (move.status === 'unsure') return say('. That is possible, but compare it with the photo.')
  return say('.')
}

/** The box on the scoresheet that this move was read from. */
function BoxOnSheet({ photo, box }) {
  const share = (n) => `${100 * n}%`
  return (
    <div className="cutout" style={{ aspectRatio: box.shape }}>
      <img
        src={photo}
        alt="This move on the scoresheet"
        style={{ width: share(1 / box.width), left: share(-box.left / box.width), top: share(-box.top / box.height) }}
      />
    </div>
  )
}

/** Lets the player say what was played: tap a likely move, or type to search the legal ones. */
export default function MoveEditor({ moves, ply, photo, onPick, onAdd, onRemove }) {
  const move = moves[ply]
  const [text, setText] = useState('')
  const box = useRef(null)
  useEffect(() => {
    box.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])
  const legal = useMemo(() => {
    const chess = new Chess()
    try {
      moves.slice(0, ply).forEach((m) => chess.move(m.san))
      return chess.moves()
    } catch {
      return [] // a move before this one is still open
    }
  }, [moves, ply])

  const typed = bare(text)
  const matches = legal.filter((san) => bare(san).toLowerCase().startsWith(typed.toLowerCase()))
  const choices = typed ? matches.slice(0, 12) : move.suggestions || []

  function submit(e) {
    e.preventDefault()
    // "Bc3" is the bishop and "bc3" the pawn, so upper and lower case only matter if both exist.
    const whole = matches.filter((san) => bare(san).length === typed.length)
    const pick = whole.find((san) => bare(san) === typed) ?? (whole.length === 1 ? whole[0] : matches.length === 1 && matches[0])
    if (pick) onPick(pick)
  }

  return (
    <div className="move-editor" ref={box}>
      {photo && move.box && <BoxOnSheet photo={photo} box={move.box} />}
      <p>
        <Explanation move={move} />
      </p>
      <form onSubmit={submit}>
        <div className="chips">
          {choices.map((san) => (
            <button key={san} type="button" className="btn" onClick={() => onPick(san)}>
              {san}
            </button>
          ))}
          {typed && !choices.length && <p className="dim">{legal.length ? 'Not possible in this position.' : 'Settle the moves above first.'}</p>}
        </div>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Or type the move, e.g. Nf3"
          aria-label="Type the move"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </form>
      <div className="move-tools">
        <button type="button" className="text-btn" onClick={onAdd}>
          <Icon name="plus" size={16} /> Add a move before this
        </button>
        <button type="button" className="text-btn" onClick={onRemove}>
          <Icon name="trash" size={16} /> Remove this move
        </button>
      </div>
    </div>
  )
}
