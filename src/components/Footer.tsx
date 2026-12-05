import { DATA_LAST_UPDATED } from '../lib/data';

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <p className="footer-clone-note">
          <strong>Unofficial clone — not affiliated with CareFirst or Zelis.</strong>{' '}
          This is a demonstration recreation of a provider-directory guest flow. It is not
          operated by, endorsed by, or connected to CareFirst BlueCross BlueShield, and it
          does not provide in-network status or member services.
        </p>
        <p>
          This directory covers Howard County, Maryland and nearby areas — 18 ZIP
          codes around Columbia, Ellicott City, and Fulton. Listings are
          validated against the source files but can change; please confirm a provider’s
          participation and availability directly with their office before seeking care.
          Network participation can vary by location and group affiliation, and coverage
          outside the service area is not universal.
        </p>
        <p>
          <strong>Data source:</strong> CareFirst Qualified Health Plan (individual-market)
          machine-readable provider files, Howard County ZIP codes only. Provider data last
          updated: {DATA_LAST_UPDATED}. This clone shows QHP individual-market data only —
          it does not include every CareFirst network or plan, and guest visitors do not see
          in-network status.
        </p>
        <div className="footer-links">
          <span>Provider Access Information</span><span>Privacy Policy</span><span>Terms of Use</span>
          <span>Search Help</span><span>Glossary</span><span>Non-Discrimination Notice</span><span>Language Assistance</span>
        </div>
        <p className="footer-lang">
          Language assistance is available in many languages, including Spanish, Chinese,
          Vietnamese, Korean, French, Arabic, Tagalog, Russian, Amharic, and others. Ask for
          an interpreter when you call a provider’s office.
        </p>
        <p className="footer-copy">CareFirst Provider Directory — unofficial demonstration clone. Data last updated {DATA_LAST_UPDATED}.</p>
      </div>
    </footer>
  );
}
