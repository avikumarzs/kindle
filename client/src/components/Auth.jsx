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
    <div style={{ maxWidth: 360, margin: '80px auto', fontFamily: 'sans-serif' }}>
      <h2>FolioFlip</h2>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 10 }}>
        {mode === 'register' && (
          <input
            type="text"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        )}
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p style={{ color: 'crimson', margin: 0 }}>{error}</p>}
        <button type="submit" disabled={loading}>
          {loading ? 'Please wait...' : mode === 'login' ? 'Log In' : 'Register'}
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          setError('');
          setMode(mode === 'login' ? 'register' : 'login');
        }}
        style={{ marginTop: 12 }}
      >
        {mode === 'login' ? 'Need an account? Register' : 'Have an account? Log In'}
      </button>
    </div>
  );
}