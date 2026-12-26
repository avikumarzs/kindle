import { useState } from 'react';
import { apiFetch, setToken } from '../api';

export default function Auth({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const trimmedEmail = email.trim();
      const trimmedName = name.trim();
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = mode === 'login'
        ? { email: trimmedEmail, password }
        : { displayName: trimmedName, email: trimmedEmail, password };

      const data = await apiFetch(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });

      setToken(data.token);
      onAuth(data.user || { email: trimmedEmail });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="ff-auth-shell">
      <div className="ff-auth-card">
        <div className="ff-brand">
          <img src="/icon.svg" alt="FolioFlip" className="ff-brand-icon" />
          <h1 className="ff-auth-title">FolioFlip</h1>
        </div>
        <p className="ff-auth-subtitle">
          {mode === 'login'
            ? 'Sign in to continue reading your library.'
            : 'Create an account to sync your EPUB library.'}
        </p>

        <form onSubmit={handleSubmit} className="ff-form">
          {mode === 'register' && (
            <label className="ff-label">
              Name
              <input
                className="ff-input"
                type="text"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
          )}

          <label className="ff-label">
            Email
            <input
              className="ff-input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          <label className="ff-label">
            Password
            <input
              className="ff-input"
              type="password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>

          {error && <div className="ff-alert ff-alert-error">{error}</div>}

          <button className="ff-btn ff-btn-primary" type="submit" disabled={loading}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Log In' : 'Create Account'}
          </button>
        </form>

        <div className="ff-auth-footer">
          <button
            className="ff-btn ff-btn-ghost"
            type="button"
            onClick={() => {
              setError('');
              setMode(mode === 'login' ? 'register' : 'login');
            }}
          >
            {mode === 'login' ? 'Need an account? Register' : 'Already have an account? Log In'}
          </button>
        </div>
      </div>
    </div>
  );
}