import { fmtTime, type Dashboard, type HistoryPoint } from '../api'
import { usePoll } from '../App'

export default function DashboardPage() {
  const { data, error } = usePoll<Dashboard>('/api/dashboard/', 5000)
  if (!data) return error ? <p className="alert error" role="alert">{error}</p> : <p>Loading…</p>
  const s = data.summary
  return (
    <div className="stack">
      <h1>Auditor dashboard</h1>
      {error && <p className="alert error">Live update failed: {error}</p>}
      <div className="stats">
        <Stat label="Occupied" value={s.occupied} testid="stat-occupied" tone="occupied" />
        <Stat label="Free" value={s.free} testid="stat-free" tone="free" />
        <Stat label="Utilization" value={`${Math.round((s.occupied / s.capacity) * 100)}%`} testid="stat-util" />
        <Stat label="Units in stock" value={data.total_quantity} testid="stat-qty" />
        <Stat label="Loads / unloads (7 d)" value={`${data.moves_last_7_days.loads} / ${data.moves_last_7_days.unloads}`} testid="stat-moves" />
      </div>

      <section className="card">
        <h2>Occupancy, past 7 days</h2>
        <p className="muted small">
          Each bar is the number of occupied vs free storage locations at the <strong>end of that UTC day</strong>;
          today's bar is the live value right now. Values are computed from pallet load/unload timestamps.
        </p>
        <HistoryChart points={data.history} capacity={s.capacity} />
        <details>
          <summary>Show as table</summary>
          <table data-testid="history-table">
            <thead><tr><th>Date (UTC)</th><th>Occupied</th><th>Free</th></tr></thead>
            <tbody>{data.history.map(h => <tr key={h.date}><td>{h.date}</td><td>{h.occupied}</td><td>{h.free}</td></tr>)}</tbody>
          </table>
        </details>
      </section>

      <section className="card">
        <h2>Pallets in stock ({data.pallets.length})</h2>
        <div className="table-scroll">
          <table data-testid="stock-table">
            <thead><tr><th>Location</th><th>Pallet</th><th>Barcode</th><th>Product</th><th>Qty</th><th>Loaded</th><th>By</th></tr></thead>
            <tbody>
              {data.pallets.map(p => (
                <tr key={p.id}><td>{p.location}</td><td>{p.pallet_number}</td><td>{p.barcode}</td><td>{p.product}</td>
                  <td>{p.quantity}</td><td>{fmtTime(p.loaded_at)}</td><td>{p.loaded_by ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Recent movements (7 days)</h2>
        <div className="table-scroll">
          <table>
            <thead><tr><th>When</th><th>Movement</th><th>Pallet</th><th>Location</th><th>By</th></tr></thead>
            <tbody>
              {data.recent_movements.map((m, i) => (
                <tr key={i}><td>{fmtTime(m.at)}</td><td>{m.kind === 'load' ? `A1 → ${m.location} (load)` : `${m.location} → A1 (unload)`}</td>
                  <td>{m.pallet_number}</td><td>{m.location}</td><td>{m.by ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value, testid, tone }: { label: string; value: string | number; testid: string; tone?: string }) {
  return <div className={`card stat ${tone ?? ''}`}><span className="muted small">{label}</span><strong data-testid={testid}>{value}</strong></div>
}

function HistoryChart({ points, capacity }: { points: HistoryPoint[]; capacity: number }) {
  const W = 560, H = 220, pad = 28, bw = (W - pad * 2) / points.length
  const y = (v: number) => ((H - pad * 2) * v) / capacity
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" data-testid="history-chart"
      aria-label={`Occupancy per day: ${points.map(p => `${p.date} ${p.occupied} occupied`).join(', ')}`}>
      {points.map((p, i) => {
        const x = pad + i * bw + bw * 0.15, w = bw * 0.7, base = H - pad
        const label = new Date(p.date + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
        return (
          <g key={p.date}>
            <title>{`${p.date}: ${p.occupied} occupied, ${p.free} free`}</title>
            <rect x={x} y={base - y(p.occupied)} width={w} height={y(p.occupied)} className="bar-occupied" />
            <rect x={x} y={base - y(capacity)} width={w} height={y(p.free)} className="bar-free" />
            <text x={x + w / 2} y={base - y(p.occupied) - 4} textAnchor="middle" className="bar-label">{p.occupied}</text>
            <text x={x + w / 2} y={H - 8} textAnchor="middle" className="axis-label">{i === points.length - 1 ? 'Today' : label}</text>
          </g>
        )
      })}
      <g className="chart-legend" transform={`translate(${pad}, 12)`}>
        <rect width="10" height="10" className="bar-occupied" /><text x="14" y="9">Occupied</text>
        <rect x="80" width="10" height="10" className="bar-free" /><text x="94" y="9">Free</text>
      </g>
    </svg>
  )
}
