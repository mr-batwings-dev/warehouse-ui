import { fmtTime, type Shuttle } from '../api'
import { usePoll } from '../App'

export default function ShuttlePage() {
  const { data, error } = usePoll<Shuttle>('/api/shuttle/', 5000)
  return (
    <section className="card narrow">
      <h1>Shuttle status</h1>
      {error && <p className="alert error" role="alert">{error}</p>}
      {data && (
        <dl className="kv" data-testid="shuttle">
          <dt>Identifier</dt><dd data-testid="shuttle-id">{data.identifier}</dd>
          <dt>Status</dt><dd><span className={`pill status-${data.status}`} data-testid="shuttle-status">{data.status}</span></dd>
          <dt>Battery</dt>
          <dd>
            <span data-testid="shuttle-battery">{data.battery_percent}%</span>
            <meter min={0} max={100} low={20} high={50} optimum={100} value={data.battery_percent} aria-label="Battery level" />
          </dd>
          <dt>Last transfer</dt>
          <dd data-testid="shuttle-last-move">
            {data.last_movement
              ? `${data.last_movement.from} → ${data.last_movement.to} (${data.last_movement.kind} ${data.last_movement.pallet_number}), ${fmtTime(data.last_movement.at)}`
              : 'None yet'}
          </dd>
          <dt>Record updated</dt><dd>{fmtTime(data.updated_at)}</dd>
        </dl>
      )}
      <p className="muted small">Values are read from the database. Live hardware telemetry is out of scope.</p>
    </section>
  )
}
