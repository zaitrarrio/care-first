export default function Landing({ onContinue, onLogin }: { onContinue: () => void; onLogin: () => void }) {
  return (
    <main className="landing" id="main">
      <div className="landing-inner">
        <div className="landing-wordmark">Smart Health <span>Provider directory</span></div>
        <h1 tabIndex={-1}>Find care</h1>
        <p className="landing-copy">
          Search for doctors, facilities, and other care providers near you. If you are a
          member, signing in tailors results to your plan and shows which providers are
          in your network. You can also browse as a guest — guest results do not show
          in-network status.
        </p>
        <div className="landing-actions">
          <button className="btn btn-primary btn-lg" onClick={onLogin}>Log in to find care</button>
          <button className="btn btn-secondary btn-lg" onClick={onContinue}>Continue without signing in</button>
          <a className="landing-help" href="#help" onClick={(e) => { e.preventDefault(); onLogin(); }}>Need help?</a>
        </div>
        <p className="landing-note">
          The Find Care tool opens on a separate provider-directory site. That site is run by
          a third party, and its content and accuracy are that provider’s responsibility.
          This clone recreates the guest experience for demonstration purposes only.
        </p>
      </div>
    </main>
  );
}
