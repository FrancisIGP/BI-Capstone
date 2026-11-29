import React, { useEffect, useState, useRef } from 'react'
import './account.css'

// API request handler
async function api(path, method = 'GET', body) {
  let response

  try {
    response = await fetch('/api/' + path, {
      method,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json'
      },
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {})
    })
  } catch {
    throw new Error(
      `Cannot connect to /api/${path}. Check Flask and Vite.`
    )
  }

  const text = await response.text()
  let data = null

  if (text.trim()) {
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error(
        `Invalid response from /api/${path} (HTTP ${response.status})`
      )
    }
  }

  if (!response.ok) {
    throw new Error(
      data?.error ||
      `Request failed: /api/${path} (HTTP ${response.status})`
    )
  }

  if (data === null && method === 'GET') {
    throw new Error(
      `Empty response from /api/${path} (HTTP ${response.status})`
    )
  }

  return data ?? {}
}

export default function AccountWorkspace() {
  const dialog = useRef(null)

  const [visible, setVisible] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [user, setUser] = useState(null)
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState([])
  const [selection, setSelection] = useState(null)
  const [loading, setLoading] = useState(false)

  // Refresh authentication and saved analyses
  async function refresh() {
    const data = await api('auth/me')

    if (!Object.prototype.hasOwnProperty.call(data, 'user')) {
      throw new Error('Invalid authentication response')
    }

    setUser(data.user ?? null)

    if (data.user) {
      const analyses = await api('saved-analyses')

      const items = Array.isArray(analyses)
        ? analyses
        : analyses.analyses ?? analyses.saved ?? analyses.items

      if (!Array.isArray(items)) {
        throw new Error('Invalid saved analyses response')
      }

      setSaved(items)
    } else {
      setSaved([])
    }
  }

  // Initialize account service
  useEffect(() => {
    refresh().catch(e => {
      console.error('Account initialization failed:', e)
      setError(e.message)
    })

    const listener = e => setSelection(e.detail)

    window.addEventListener('gdpeso-selection', listener)

    return () => {
      window.removeEventListener('gdpeso-selection', listener)
    }
  }, [])

  // Execute account actions
  async function action(fn) {
    setError('')
    setLoading(true)

    try {
      await fn()
      await refresh()
    } catch (e) {
      console.error('Account action failed:', e)
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  // Open and close modal
  useEffect(() => {
    if (!dialog.current) return

    if (visible && !dialog.current.open) {
      dialog.current.showModal()
    } else if (!visible && dialog.current.open) {
      dialog.current.close()
    }
  }, [visible])

  // Refresh account information when opening modal
  async function openWorkspace() {
    setVisible(true)
    setError('')
    setLoading(true)

    try {
      await refresh()
    } catch (e) {
      console.error('Workspace refresh failed:', e)
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  // Login and registration
  function handleAuthentication(e) {
    e.preventDefault()

    const data = Object.fromEntries(
      new FormData(e.currentTarget)
    )

    data.username = data.username.trim()

    if (
      register &&
      data.password !== data.confirmPassword
    ) {
      setError('Passwords do not match')
      return
    }

    delete data.confirmPassword

    action(async () => {
      if (register) {
        await api('auth/register', 'POST', data)
        setRegister(false)
      }

      await api('auth/login', 'POST', data)
      setShowPassword(false)
    })
  }

  // Save current economic analysis
  function handleSave(e) {
    e.preventDefault()

    if (!selection) {
      setError('Select an economic dataset first.')
      return
    }

    const data = Object.fromEntries(
      new FormData(e.currentTarget)
    )

    action(() =>
      api('saved-analyses', 'POST', {
        ...data,
        config: selection
      })
    )
  }

  // Restore saved chart configuration
  function restoreAnalysis(item) {
    try {
      const config =
        typeof item.config === 'string'
          ? JSON.parse(item.config)
          : item.config

      if (!config) {
        throw new Error('Missing chart configuration')
      }

      window.dispatchEvent(
        new CustomEvent('gdpeso-restore', {
          detail: config
        })
      )

      setVisible(false)
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <>
      <button
        className="account-trigger"
        onClick={openWorkspace}
      >
        {user ? 'My workspace' : 'Sign in'}
      </button>

      <dialog
        ref={dialog}
        className="account-dialog"
        onClose={() => setVisible(false)}
      >
        <section className="account-body">

          <div className="account-heading">
            <span className="account-brand">
              GDPeso / Research
            </span>

            <button
              type="button"
              className="account-close"
              aria-label="Close"
              onClick={() => setVisible(false)}
            >
              ×
            </button>

            <h3>
              {user
                ? 'My research workspace'
                : register
                  ? 'Create your account'
                  : 'Welcome back'}
            </h3>
          </div>

          <div className="account-content">

            <p className="account-subtitle">
              Save economic analyses and research notes
              in your personal workspace.
            </p>

            {error && (
              <p role="alert">
                {error}
              </p>
            )}

            {!user ? (
              <form onSubmit={handleAuthentication}>

                <label>
                  Username

                  <input
                    name="username"
                    autoComplete="username"
                    placeholder="Enter your username"
                    required
                    minLength={3}
                    maxLength={32}
                    pattern="[A-Za-z0-9_]+"
                  />
                </label>

                <label>
                  Password

                  <input
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      register
                        ? 'new-password'
                        : 'current-password'
                    }
                    placeholder="Enter your password"
                    required
                    minLength={12}
                    maxLength={128}
                  />
                </label>

                {register && (
                  <label>
                    Confirm password

                    <input
                      name="confirmPassword"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Confirm your password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                  </label>
                )}

                <label className="account-check">
                  <input
                    type="checkbox"
                    checked={showPassword}
                    onChange={e =>
                      setShowPassword(e.target.checked)
                    }
                  />

                  Show password
                </label>

                <button
                  type="submit"
                  disabled={loading}
                >
                  {loading
                    ? 'Please wait...'
                    : register
                      ? 'Register'
                      : 'Sign in'}
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setRegister(!register)
                    setError('')
                  }}
                >
                  {register
                    ? 'Existing account'
                    : 'Create account'}
                </button>

              </form>
            ) : (
              <>
                <p>
                  Signed in as <strong>{user.username}</strong>

                  <button
                    disabled={loading}
                    onClick={() =>
                      action(() =>
                        api('auth/logout', 'POST')
                      )
                    }
                  >
                    Sign out
                  </button>
                </p>

                <form onSubmit={handleSave}>

                  <label>
                    Analysis title

                    <input
                      name="title"
                      placeholder="Enter analysis title"
                      required
                      maxLength={160}
                    />
                  </label>

                  <label>
                    Research notes

                    <textarea
                      name="notes"
                      placeholder="Write your observations..."
                      maxLength={4000}
                    />
                  </label>

                  {!selection && (
                    <p className="account-subtitle">
                      Select a dataset in the dashboard
                      before saving an analysis.
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={!selection || loading}
                  >
                    {loading
                      ? 'Please wait...'
                      : 'Save current explorer selection'}
                  </button>

                </form>

                <h4>Saved analyses ({saved.length})</h4>

                {saved.length === 0 && (
                  <p className="account-subtitle">
                    You have no saved analyses yet.
                  </p>
                )}

                {saved.map(item => (
                  <div key={item.id}>

                    <strong>{item.title}</strong>

                    <p>{item.notes}</p>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => restoreAnalysis(item)}
                    >
                      Restore filters
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        action(() =>
                          api(
                            'saved-analyses/' + item.id,
                            'DELETE'
                          )
                        )
                      }
                    >
                      Delete
                    </button>

                  </div>
                ))}
              </>
            )}

          </div>
        </section>
      </dialog>
    </>
  )
}