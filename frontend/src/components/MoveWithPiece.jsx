import { PIECES } from './pieces'

const NAMES = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' }

/** A move with a small picture in place of the letter of the piece. */
export default function MoveWithPiece({ san }) {
  const name = NAMES[san[0]]
  if (!name) return san
  return (
    <>
      <span className="figurine" role="img" aria-label={name} style={{ '--shape': `url("${PIECES[`w${san[0]}`]}")` }} />
      {san.slice(1)}
    </>
  )
}
