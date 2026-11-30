export default function RecordDetailSection({ title, items, children }) {
  return <section className="record-detail-section">
    <h3>{title}</h3>
    {items?.length > 0 && <div className="record-detail-section-grid">
      {items.map(([label, value]) => <div className="record-detail-section-item" key={label}>
        <b>{label}</b><span>{value == null || value === '' ? 'Not recorded' : value}</span>
      </div>)}
    </div>}
    {children}
  </section>;
}
