declare const __API_BASE_URL__: string
export const API_BASE_URL = __API_BASE_URL__

export type Role = 'admin' | 'auditor' | 'technician'
export interface Me { id: number; username: string; role: Role }
export interface Pallet {
  id: number; pallet_number: string; barcode: string; product: string; quantity: number; location: string
  loaded_at: string; loaded_by: string | null; unloaded_at: string | null; unloaded_by: string | null
}
export interface Location { code: string; kind: 'transfer' | 'storage'; pallet: Pallet | null }
export interface Summary { capacity: number; occupied: number; free: number }
export interface WarehouseState { locations: Location[]; summary: Summary; generated_at: string }
export interface Shuttle {
  identifier: string; status: string; battery_percent: number; updated_at: string
  last_movement: { at: string; kind: 'load' | 'unload'; from: string; to: string; pallet_number: string } | null
}
export interface HistoryPoint { date: string; as_of: string; occupied: number; free: number }
export interface Movement { at: string; kind: 'load' | 'unload'; by: string | null; pallet_number: string; location: string }
export interface Dashboard {
  summary: Summary; total_quantity: number; moves_last_7_days: { loads: number; unloads: number }
  history: HistoryPoint[]; pallets: Pallet[]; recent_movements: Movement[]; generated_at: string
}
export interface UserRow { id: number; username: string; role: Role; is_active: boolean; date_joined: string; last_login: string | null }

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {}) {
    super(message)
  }
}

const TOKEN_KEY = 'wh_token'
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}
let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn }

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(API_BASE_URL + path, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Token ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    // DRF errors: {"detail": "..."} or {"field": ["msg", ...]}
    const fields: Record<string, string> = {}
    for (const [k, v] of Object.entries(data)) if (k !== 'detail') fields[k] = Array.isArray(v) ? v.join(' ') : String(v)
    const message = data.detail ?? (Object.values(fields)[0] || `Request failed (${res.status}).`)
    throw new ApiError(res.status, message, fields)
  }
  return data as T
}

export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—')

/** "3 d 4 h" / "5 h" / "12 min" between two instants (end defaults to now). */
export function fmtDuration(fromIso: string, toIso?: string | null) {
  const mins = Math.max(0, Math.floor(((toIso ? Date.parse(toIso) : Date.now()) - Date.parse(fromIso)) / 60000))
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60)
  return d ? `${d} d ${h} h` : h ? `${h} h` : `${mins} min`
}
