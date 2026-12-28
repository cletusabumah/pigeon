export default function Loading({ children }) {
  return (
    <div className="loading soft" role="status">
      <span className="spinner" /> {children}
    </div>
  )
}
