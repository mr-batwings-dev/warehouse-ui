import { useState, type FormEvent } from 'react'
import { api, ApiError, fmtTime, type Role, type UserRow } from '../api'
import { useAuth, usePoll } from '../App'

const ROLES: Role[] = ['admin', 'auditor', 'technician']

export default function UsersPage() {
  const { user: me } = useAuth()
  const { data, error, reload } = usePoll<UserRow[]>('/api/users/', 10000)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [createErr, setCreateErr] = useState<ApiError | null>(null)
  const [resetFor, setResetFor] = useState<UserRow | null>(null)

  async function run(fn: () => Promise<unknown>, ok: string) {
    try { await fn(); setNotice({ kind: 'success', text: ok }) }
    catch (e) { setNotice({ kind: 'error', text: (e as Error).message }) }
    reload()
  }

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const body = Object.fromEntries(new FormData(form))
    setCreateErr(null)
    try {
      await api('/api/users/', { method: 'POST', body })
      setNotice({ kind: 'success', text: `Created user ${body.username}.` })
      form.reset(); reload()
    } catch (err) { setCreateErr(err as ApiError) }
  }

  async function resetPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const u = resetFor!
    const password = new FormData(e.currentTarget).get('password')
    await run(() => api(`/api/users/${u.id}/password/`, { method: 'POST', body: { password } }),
      `Password for ${u.username} was reset. Their existing sessions were signed out.`)
    setResetFor(null)
  }

  const fe = (k: string) => createErr?.fields[k] && <span className="field-error">{createErr.fields[k]}</span>

  return (
    <div className="stack">
      <h1>User administration</h1>
      <div aria-live="polite">
        {notice && <p className={`alert ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
        {error && <p className="alert error">{error}</p>}
      </div>

      <section className="card">
        <h2>Create user</h2>
        <form className="form inline" onSubmit={create} aria-label="Create user">
          <label>Username<input name="username" required minLength={3} maxLength={150} autoComplete="off" />{fe('username')}</label>
          <label>Initial password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />{fe('password')}</label>
          <label>Role
            <select name="role" defaultValue="technician">{ROLES.map(r => <option key={r}>{r}</option>)}</select>
          </label>
          <button className="primary">Create</button>
        </form>
        {createErr && !Object.keys(createErr.fields).length && <p className="alert error" role="alert">{createErr.message}</p>}
      </section>

      <section className="card">
        <h2>Users</h2>
        <div className="table-scroll">
          <table data-testid="users-table">
            <thead><tr><th>Username</th><th>Role</th><th>Access</th><th>Last login</th><th>Actions</th></tr></thead>
            <tbody>
              {data?.map(u => {
                const self = u.id === me?.id
                return (
                  <tr key={u.id} data-testid={`user-row-${u.username}`} className={u.is_active ? '' : 'inactive'}>
                    <td>{u.username}{self && <span className="muted"> (you)</span>}</td>
                    <td>
                      <select aria-label={`Role for ${u.username}`} value={u.role} disabled={self}
                        onChange={e => run(() => api(`/api/users/${u.id}/`, { method: 'PATCH', body: { role: e.target.value } }),
                          `${u.username} is now ${e.target.value}.`)}>
                        {ROLES.map(r => <option key={r}>{r}</option>)}
                      </select>
                    </td>
                    <td>{u.is_active ? 'Active' : 'Removed'}</td>
                    <td>{fmtTime(u.last_login)}</td>
                    <td className="row wrap">
                      <button onClick={() => setResetFor(u)}>Reset password</button>
                      {!self && (u.is_active
                        ? <button className="danger" onClick={() => confirm(`Remove access for ${u.username}? They will be signed out immediately.`)
                            && run(() => api(`/api/users/${u.id}/`, { method: 'PATCH', body: { is_active: false } }), `Access removed for ${u.username}.`)}>Remove access</button>
                        : <button onClick={() => run(() => api(`/api/users/${u.id}/`, { method: 'PATCH', body: { is_active: true } }), `Access restored for ${u.username}.`)}>Restore access</button>)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {resetFor && (
        <section className="card" aria-label="Reset password">
          <h2>Reset password for {resetFor.username}</h2>
          <form className="form inline" onSubmit={resetPassword}>
            <label>New password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" autoFocus /></label>
            <button className="primary">Set password</button>
            <button type="button" onClick={() => setResetFor(null)}>Cancel</button>
          </form>
        </section>
      )}
    </div>
  )
}
