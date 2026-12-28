import Icon from './Icon'
import SheetAndBoard from './SheetAndBoard'

/** What Pigeon does, for someone who has no games here yet. */
export default function Hero({ onScan, onPaste }) {
  return (
    <section className="hero">
      <SheetAndBoard />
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
