import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, fmtTime, type Location, type Pallet, type WarehouseState } from '../api'
import { can, useAuth, usePoll } from '../App'

type Notice = { kind: 'success' | 'error'; text: string } | null

export default function MapPage() {
  const { user } = useAuth()
  const { data, error, reload } = usePoll<WarehouseState>('/api/warehouse/', 3000)
  const [selected, setSelected] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [loadOpen, setLoadOpen] = useState(false)
  const operator = can.operateStock(user?.role)
  const detailsRef = useRef<HTMLElement>(null)
  const select = (code: string) => {
    setSelected(code)
    // single-column (mobile) layout: details sit below the grid, so bring them into view
    if (window.matchMedia('(max-width: 800px)').matches) detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const loc = data?.locations.find(l => l.code === selected) ?? null
  const free = data?.locations.filter(l => l.kind === 'storage' && !l.pallet).map(l => l.code) ?? []

  return (
    <div className="map-page">
      <section className="card">
        <div className="row between wrap">
          <h1>Warehouse map</h1>
          {operator && (
            <button className="primary" onClick={() => setLoadOpen(true)} disabled={!data || free.length === 0}>
              Load pallet
            </button>
          )}
        </div>
        {data && (
          <p className="muted" data-testid="map-summary">
            <strong>{data.summary.occupied}</strong> occupied · <strong>{data.summary.free}</strong> free ·{' '}
            {data.summary.capacity} storage locations
            <span className={`live ${error ? 'stale' : ''}`} data-testid="live-indicator">
              {error ? '● Offline' : '● Live'} · updated {new Date(data.generated_at).toLocaleTimeString()}
            </span>
          </p>
        )}
        {operator && data && free.length === 0 && (
          <p className="alert error" role="status">Warehouse full: unload a pallet before loading another.</p>
        )}
        <div aria-live="polite">
          {notice && <p className={`alert ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
          {error && <p className="alert error">Live update failed: {error}</p>}
        </div>
        {data ? <Grid locations={data.locations} selected={selected} onSelect={select} /> : !error && <p>Loading…</p>}
        <Legend />
      </section>

      <aside className="card details" aria-label="Location details" ref={detailsRef}>
        {loc ? (
          <LocationDetails
            key={loc.code + (loc.pallet?.id ?? '')}
            loc={loc}
            operator={operator}
            onLoadHere={() => setLoadOpen(true)}
            onUnloaded={(p) => { setNotice({ kind: 'success', text: `Unloaded ${p.pallet_number} from ${p.location} to A1. It has left stock.` }); reload() }}
            onError={(text) => { setNotice({ kind: 'error', text }); reload() }}
          />
        ) : (
          <p className="muted">Select a location to see its details.</p>
        )}
      </aside>

      {loadOpen && (
        <LoadDialog
          free={free}
          initial={loc && !loc.pallet && loc.kind === 'storage' ? loc.code : ''}
          onClose={() => setLoadOpen(false)}
          onLoaded={(p) => {
            setLoadOpen(false)
            setSelected(p.location)
            setNotice({ kind: 'success', text: `Loaded ${p.pallet_number} into ${p.location}.` })
            reload()
          }}
        />
      )}
    </div>
  )
}

function Grid({ locations, selected, onSelect }: { locations: Location[]; selected: string | null; onSelect: (c: string) => void }) {
  const cols = ['A', 'B', 'C', 'D', 'E']
  return (
    <div className="grid" aria-label="Warehouse floor, columns A to E, rows 1 to 5">
      <span />
      {cols.map(c => <span key={c} className="axis">{c}</span>)}
      {[1, 2, 3, 4, 5].map(r => (
        <div key={r} className="grid-row">
          <span className="axis">{r}</span>
          {cols.map(c => {
            const l = locations.find(x => x.code === c + r)!
            const state = l.kind === 'transfer' ? 'transfer' : l.pallet ? 'occupied' : 'free'
            const label = state === 'transfer' ? 'Transfer point' : state === 'occupied' ? 'Occupied' : 'Free'
            return (
              <button
                key={l.code}
                className={`cell ${state} ${selected === l.code ? 'selected' : ''}`}
                data-testid={`cell-${l.code}`}
                data-state={state}
                aria-pressed={selected === l.code}
                aria-label={`${l.code}: ${label}${l.pallet ? `, pallet ${l.pallet.pallet_number}` : ''}`}
                onClick={() => onSelect(l.code)}
              >
                <span className="code">{l.code}</span>
                <span className="state">{state === 'transfer' ? '⇄' : state === 'occupied' ? '■' : '□'}<span className="word"> {label === 'Transfer point' ? 'Transfer' : label}</span></span>
                {l.pallet && <span className="pn">{l.pallet.pallet_number}</span>}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Legend() {
  return (
    <ul className="legend" aria-label="Legend">
      <li><span className="swatch free" /> □ Free storage</li>
      <li><span className="swatch occupied" /> ■ Occupied storage</li>
      <li><span className="swatch transfer" /> ⇄ A1 transfer point (pallets enter/leave here)</li>
    </ul>
  )
}

function LocationDetails({ loc, operator, onLoadHere, onUnloaded, onError }: {
  loc: Location; operator: boolean; onLoadHere: () => void
  onUnloaded: (p: Pallet) => void; onError: (msg: string) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const p = loc.pallet

  async function unload() {
    if (!p) return
    setBusy(true)
    try {
      onUnloaded(await api<Pallet>(`/api/pallets/${p.id}/unload/`, { method: 'POST' }))
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false); setConfirming(false)
    }
  }

  if (loc.kind === 'transfer') {
    return (
      <>
        <h2>A1 — Transfer point</h2>
        <p className="muted">Pallets are palletized here on load and returned here on unload, then leave stock. A1 never stores pallets.</p>
      </>
    )
  }
  if (!p) {
    return (
      <>
        <h2>{loc.code} — Free</h2>
        <p className="muted">This storage location is empty.</p>
        {operator && <button className="primary" onClick={onLoadHere}>Load into {loc.code}</button>}
      </>
    )
  }
  return (
    <>
      <h2>{loc.code} — Occupied</h2>
      <dl className="kv" data-testid="pallet-details">
        <dt>Pallet number</dt><dd>{p.pallet_number}</dd>
        <dt>Barcode</dt><dd>{p.barcode}</dd>
        <dt>Product</dt><dd>{p.product}</dd>
        <dt>Quantity</dt><dd>{p.quantity}</dd>
        <dt>Loaded</dt><dd>{fmtTime(p.loaded_at)}{p.loaded_by ? ` by ${p.loaded_by}` : ''}</dd>
      </dl>
      {operator && !confirming && <button className="danger" onClick={() => setConfirming(true)}>Unload</button>}
      {operator && confirming && (
        <div className="confirm" role="group" aria-label="Confirm unload">
          <p>Return <strong>{p.pallet_number}</strong> from {loc.code} to A1? It will leave warehouse stock.</p>
          <div className="row">
            <button className="danger" onClick={unload} disabled={busy}>{busy ? 'Unloading…' : 'Confirm unload'}</button>
            <button onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      )}
    </>
  )
}

function LoadDialog({ free, initial, onClose, onLoaded }: {
  free: string[]; initial: string; onClose: () => void; onLoaded: (p: Pallet) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [err, setErr] = useState<ApiError | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true); setErr(null)
    try {
      onLoaded(await api<Pallet>('/api/pallets/', { method: 'POST', body: { ...f, quantity: Number(f.quantity) } }))
    } catch (e) {
      setErr(e as ApiError)
      setBusy(false)
    }
  }
  const fe = (k: string) => err?.fields[k] && <span className="field-error">{err.fields[k]}</span>

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="load-title">
      <form onSubmit={submit} className="form">
        <h2 id="load-title">Load pallet</h2>
        <p className="muted">The pallet is palletized at A1 and the shuttle moves it to the destination.</p>
        <label>Pallet number<input name="pallet_number" required maxLength={32} pattern="[A-Za-z0-9\-]+" title="Letters, digits and hyphens" />{fe('pallet_number')}</label>
        <label>Barcode<input name="barcode" required minLength={4} maxLength={64} pattern="[A-Za-z0-9\-]+" title="Letters, digits and hyphens, at least 4" />{fe('barcode')}</label>
        <label>Item / product name<input name="product" required maxLength={120} />{fe('product')}</label>
        <label>Quantity<input name="quantity" type="number" required min={1} max={100000} step={1} inputMode="numeric" />{fe('quantity')}</label>
        <label>Destination
          <select name="location" required defaultValue={initial}>
            <option value="" disabled>Choose a free location</option>
            {free.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          {fe('location')}
        </label>
        {err && <p className="alert error" role="alert">{err.status === 409 || !Object.keys(err.fields).length ? err.message : 'Please fix the highlighted fields.'}</p>}
        <div className="row end">
          <button type="button" onClick={() => ref.current?.close()} disabled={busy}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Loading…' : 'Load'}</button>
        </div>
      </form>
    </dialog>
  )
}
