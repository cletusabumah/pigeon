import pigeon from '../assets/pigeon.svg'

/** A screen with nothing on it yet: says why, and what to do next. */
export default function Empty({ title, children, actions }) {
  return (
    <div className="panel empty">
      <img src={pigeon} alt="" />
      <h2>{title}</h2>
      <p className="soft">{children}</p>
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  )
}
