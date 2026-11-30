import { useState, type FormEvent } from 'react'
import { api, fmtDuration, fmtTime, type Dashboard, type HistoryPoint, type Pallet } from '../api'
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

      <StockTable pallets={data.pallets} />
      <ProductTotals pallets={data.pallets} />
      <PalletLookup />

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

const matches = (p: Pallet, q: string) =>
  [p.location, p.pallet_number, p.barcode, p.product, p.loaded_by ?? ''].some(v => v.toLowerCase().includes(q))

function StockTable({ pallets }: { pallets: Pallet[] }) {
  const [q, setQ] = useState('')
  const rows = q ? pallets.filter(p => matches(p, q.trim().toLowerCase())) : pallets
  return (
    <section className="card">
      <div className="row between wrap">
        <h2>Pallets in stock ({pallets.length})</h2>
        <div className="row wrap">
          <input className="search" type="search" placeholder="Filter by location, pallet, barcode, product…"
            aria-label="Filter pallets in stock" value={q} onChange={e => setQ(e.target.value)} />
          <button onClick={() => downloadCsv(rows)} disabled={!rows.length}>Export CSV</button>
        </div>
      </div>
      <div className="table-scroll">
        <table data-testid="stock-table">
          <thead><tr><th>Location</th><th>Pallet</th><th>Barcode</th><th>Product</th><th>Qty</th><th>Loaded</th><th>In stock for</th><th>By</th></tr></thead>
          <tbody>
            {rows.map(p => (
              <tr key={p.id}><td>{p.location}</td><td>{p.pallet_number}</td><td>{p.barcode}</td><td>{p.product}</td>
                <td>{p.quantity}</td><td>{fmtTime(p.loaded_at)}</td><td>{fmtDuration(p.loaded_at)}</td><td>{p.loaded_by ?? '—'}</td></tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="muted">No pallets match “{q}”.</p>}
      </div>
    </section>
  )
}

function ProductTotals({ pallets }: { pallets: Pallet[] }) {
  const totals = new Map<string, { pallets: number; units: number }>()
  for (const p of pallets) {
    const t = totals.get(p.product) ?? { pallets: 0, units: 0 }
    totals.set(p.product, { pallets: t.pallets + 1, units: t.units + p.quantity })
  }
  const rows = [...totals].sort((a, b) => b[1].units - a[1].units)
  return (
    <section className="card">
      <h2>Stock by product</h2>
      <div className="table-scroll">
        <table data-testid="product-totals">
          <thead><tr><th>Product</th><th>Pallets</th><th>Units</th></tr></thead>
          <tbody>{rows.map(([name, t]) => <tr key={name}><td>{name}</td><td>{t.pallets}</td><td>{t.units}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  )
}

function PalletLookup() {
  const [results, setResults] = useState<Pallet[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const q = String(new FormData(e.currentTarget).get('q') ?? '')
    setError(null)
    try { setResults(await api<Pallet[]>(`/api/pallets/search/?q=${encodeURIComponent(q)}`)) }
    catch (err) { setResults(null); setError((err as Error).message) }
  }
  return (
    <section className="card">
      <h2>Pallet lookup (including pallets that have left)</h2>
      <form className="row wrap" onSubmit={search} role="search" aria-label="Pallet lookup">
        <input className="search" name="q" type="search" required minLength={2} placeholder="Pallet number, barcode or product"
          aria-label="Pallet number, barcode or product" />
        <button className="primary">Search</button>
      </form>
      {error && <p className="alert error" role="alert">{error}</p>}
      {results && (
        <div className="table-scroll">
          <table data-testid="lookup-results">
            <thead><tr><th>Pallet</th><th>Product</th><th>Qty</th><th>Location</th><th>Status</th><th>Loaded</th><th>Unloaded</th><th>Stayed</th></tr></thead>
            <tbody>
              {results.map(p => (
                <tr key={p.id}>
                  <td>{p.pallet_number}<div className="muted small">{p.barcode}</div></td><td>{p.product}</td><td>{p.quantity}</td><td>{p.location}</td>
                  <td>{p.unloaded_at ? <span className="badge-out">Left stock</span> : <span className="badge-in">In stock</span>}</td>
                  <td>{fmtTime(p.loaded_at)}{p.loaded_by && <div className="muted small">by {p.loaded_by}</div>}</td>
                  <td>{fmtTime(p.unloaded_at)}{p.unloaded_by && <div className="muted small">by {p.unloaded_by}</div>}</td>
                  <td>{fmtDuration(p.loaded_at, p.unloaded_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!results.length && <p className="muted">No pallets found.</p>}
          {results.length === 50 && <p className="muted small">Showing the 50 most recent matches; refine the search.</p>}
        </div>
      )}
    </section>
  )
}

function downloadCsv(pallets: Pallet[]) {
  // Quote every cell; prefix cells that spreadsheets would treat as formulas.
  const cell = (v: string | number | null) => {
    const s = String(v ?? '')
    return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`
  }
  const header = ['location', 'pallet_number', 'barcode', 'product', 'quantity', 'loaded_at', 'loaded_by']
  const lines = [header, ...pallets.map(p => [p.location, p.pallet_number, p.barcode, p.product, p.quantity, p.loaded_at, p.loaded_by])]
  const url = URL.createObjectURL(new Blob([lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `warehouse-stock-${new Date().toISOString().slice(0, 10)}.csv` })
  a.click()
  URL.revokeObjectURL(url)
}
