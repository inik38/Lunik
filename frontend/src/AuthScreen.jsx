import { useState } from 'react'

function AuthScreen({ onAuthenticated, initialError = '' }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initialError)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const response = await fetch(`/api/${mode === 'register' ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.detail || 'Не удалось выполнить запрос')
      }

      onAuthenticated(data.user)
    } catch (requestError) {
      setError(requestError.message || 'Не удалось связаться с сервером авторизации')
    } finally {
      setSubmitting(false)
    }
  }

  const switchMode = () => {
    setMode((current) => current === 'login' ? 'register' : 'login')
    setError('')
  }

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark">S</span>
          <span>Smart Time</span>
        </div>
        <h1>{mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h1>
        <p className="auth-description">
          {mode === 'login' ? 'Войдите, чтобы открыть свой планировщик.' : 'Зарегистрируйтесь, чтобы начать планировать.'}
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="auth-username">Имя пользователя</label>
          <input
            id="auth-username"
            autoComplete="username"
            minLength={3}
            maxLength={32}
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Например, alex"
          />

          <label htmlFor="auth-password">Пароль</label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={12}
            maxLength={128}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Не менее 12 символов"
          />

          {error && <p className="auth-error" role="alert">{error}</p>}

          <button className="primary-btn auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
          </button>
        </form>

        <p className="auth-switch">
          {mode === 'login' ? 'Ещё нет аккаунта?' : 'Уже есть аккаунт?'}
          <button type="button" onClick={switchMode}>
            {mode === 'login' ? 'Создать аккаунт' : 'Войти'}
          </button>
        </p>
        {mode === 'register' && (
          <p className="auth-hint">Имя: латинские буквы, цифры, точка, дефис или _. Пароль — от 12 символов.</p>
        )}
      </section>
    </main>
  )
}

export default AuthScreen
