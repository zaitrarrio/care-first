import { useState } from 'react';

export default function Header({ onHome, onLogin, network }: { onHome: () => void; onLogin: () => void; network: string }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [lang, setLang] = useState('English');
  return (
    <header className="site-header">
      <button className="wordmark" onClick={onHome} aria-label="CareFirst directory home">
        <span className="wordmark-care">CareFirst</span>
        <span className="wordmark-sub">Provider Directory</span>
      </button>
      <div className="header-right">
        <span className="header-network" title="Selected network">{network}</span>
        <button className="icon-btn" aria-label="Search" onClick={onHome}>⌕</button>
        <button className="icon-btn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>☰</button>
        {menuOpen && (
          <div className="header-menu">
            <div className="menu-label">Language</div>
            {['English', 'Español'].map((l) => (
              <button key={l} className={lang === l ? 'menu-item active' : 'menu-item'} onClick={() => setLang(l)}>{l}</button>
            ))}
            <div className="menu-label">Account</div>
            <button className="menu-item" onClick={() => { setMenuOpen(false); onLogin(); }}>Log In</button>
          </div>
        )}
      </div>
    </header>
  );
}
