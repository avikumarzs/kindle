const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3000';

export function getToken() {
  return localStorage.getItem('folioflip_token');
}

export function setToken(token) {
  if (token) localStorage.setItem('folioflip_token', token);
  else localStorage.removeItem('folioflip_token');
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}