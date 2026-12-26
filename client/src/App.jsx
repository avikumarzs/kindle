import { useEffect, useState } from 'react';
import { getToken, setToken } from './api';
import Auth from './components/Auth';
import Library from './components/Library';
import Reader from './components/Reader';

export default function App() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [activeBook, setActiveBook] = useState(null);
  const [justAuthed, setJustAuthed] = useState(false);

  useEffect(() => {
    if (!justAuthed) return;
    const timer = setTimeout(() => setJustAuthed(false), 900);
    return () => clearTimeout(timer);
  }, [justAuthed]);

  function handleLogout() {
    setToken(null);
    setActiveBook(null);
    setJustAuthed(false);
    setAuthed(false);
  }

  if (!authed) {
    return (
      <Auth
        onAuth={() => {
          setJustAuthed(true);
          setAuthed(true);
        }}
      />
    );
  }

  if (activeBook) {
    return <Reader book={activeBook} onBack={() => setActiveBook(null)} />;
  }

  return (
    <div className={justAuthed ? 'ff-library-enter' : ''}>
      <Library onOpenBook={setActiveBook} onLogout={handleLogout} />
    </div>
  );
}