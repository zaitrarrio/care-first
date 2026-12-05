import { useState } from 'react';
import type { Lang } from '../lib/voice';
import { MenuIcon, SearchIcon } from './icons';

export default function Header({ onHome, onLogin, network, lang, onLangChange }: {
  onHome: () => void;
  onLogin: () => void;
  network: string;
  lang: Lang;
  onLangChange: (l: Lang) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="site-header">
      <button className="wordmark" onClick={onHome} aria-label="CareFirst directory home">
        <span className="wordmark-care">CareFirst</span>
        <span className="wordmark-sub">Provider directory</span>
      </button>
      <div className="header-right">
        <span className="header-network">{network}</span>
        <button className="icon-btn" aria-label="Search" onClick={onHome}><SearchIcon size={20} /></button>
        <button className="icon-btn" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><MenuIcon size={20} /></button>
        {menuOpen && (
          <div className="header-menu">
            <div className="menu-label">Language</div>
            {(['English', 'Español'] as const).map((l) => {
              const value: Lang = l === 'Español' ? 'es' : 'en';
              return (
                <button key={l} className={lang === value ? 'menu-item active' : 'menu-item'} aria-pressed={lang === value} onClick={() => { onLangChange(value); setMenuOpen(false); }}>{l}</button>
              );
            })}
            <div className="menu-label">Account</div>
            <button className="menu-item" onClick={() => { setMenuOpen(false); onLogin(); }}>Log in</button>
          </div>
        )}
      </div>
    </header>
  );
}
