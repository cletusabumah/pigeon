/** Chooses what a panel shows. `tabs` lists [id, label, extra]; the extra stands behind the label. */
export default function Tabs({ label, tabs, current, onChange }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {tabs.map(([id, text, extra]) => (
        <button key={id} type="button" aria-pressed={id === current} onClick={() => onChange(id)}>
          {text}
          {extra}
        </button>
      ))}
    </div>
  )
}
