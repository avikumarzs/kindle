import { useState } from 'react';
import { getToken, setToken } from './api';
import Auth from './components/Auth';
import Library from './components/Library';
import Reader from './components/Reader';

export default function App() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [activeBook, setActiveBook] = useState(null);

  function handleLogout() {
    setToken(null);
    setActiveBook(null);
    setAuthed(false);
  }

  if (!authed) {
    return <Auth onAuth={() => setAuthed(true)} />;
  }

  if (activeBook) {
    return <Reader book={activeBook} onBack={() => setActiveBook(null)} />;
  }

  return <Library onOpenBook={setActiveBook} onLogout={handleLogout} />;
}