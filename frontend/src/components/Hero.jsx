import { useEffect, useState } from 'react'
import scoresheet from '../assets/scoresheet.svg'
import { playThrough } from '../utils/position'
import ChessBoard from './ChessBoard'
import Icon from './Icon'

// The game on the drawn sheet: Morphy at the Paris opera, 1858.
const STEPS = playThrough(
  `e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1
   Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#`.split(/\s+/)
)
const LAST = STEPS.length - 1
const START = 13 // where the game gets interesting
const stillImages = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where a move stands on the drawn sheet, in percent. The sheet is 300 wide and 400 high. */
const boxOf = (step) => {
  const ply = step - 1
  return { left: `${(42 + (ply % 2) * 121) / 3}%`, top: `${(78 + Math.floor(ply / 2) * 15.6) / 4}%`, width: `${121 / 3}%`, height: `${15.6 / 4}%` }
}

/** What Pigeon does, for someone who has no games here yet: a sheet on paper, and its game on a board. */
export default function Hero({ onScan, onPaste }) {
  const [step, setStep] = useState(START)
  const [playing, setPlaying] = useState(() => !stillImages())
  const running = playing && step < LAST

  useEffect(() => {
    if (!running) return undefined
    const id = setTimeout(() => setStep(step + 1), 1500)
    return () => clearTimeout(id)
  }, [running, step])

  return (
    <section className="hero">
      <div className="hero-picture">
        <div className="hero-sheet">
          <img src={scoresheet} alt="A scoresheet filled in by hand" />
          <span className="hero-move" style={boxOf(step)} />
        </div>
        <div className="hero-board">
          <ChessBoard fen={STEPS[step].fen} move={STEPS[step]} slide={STEPS[step]} label="The game from the scoresheet on a board" />
          <button
            type="button"
            className="icon-btn hero-play"
            aria-label={running ? 'Pause the game' : 'Play the game'}
            onClick={() => {
              if (step === LAST) setStep(START)
              setPlaying(!running)
            }}
          >
            <Icon name={running ? 'pause' : 'play'} size={18} />
          </button>
        </div>
      </div>
      <div className="hero-text">
        <h1>Your scoresheets, ready to replay</h1>
        <p className="soft">Take a photo. Pigeon reads the moves, checks them against the rules and keeps the game.</p>
        <button type="button" className="btn green wide" onClick={onScan}>
          <Icon name="camera" size={24} /> Scan a scoresheet
        </button>
        <button type="button" className="btn wide" onClick={onPaste}>
          <Icon name="paste" /> Paste moves
        </button>
      </div>
    </section>
  )
}
