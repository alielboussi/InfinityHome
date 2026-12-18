import React from 'react';
import { Link } from 'react-router-dom';
import BackToDashboard from './BackToDashboard';

/** Placeholder until the Carpentry app ships on-site measurements. */
export default function CarpentryOnSiteMeasurementsPage() {
  return (
    <div className="page-pad" style={{ padding: 20, maxWidth: 720 }}>
      <BackToDashboard />
      <p style={{ marginTop: 12 }}>
        <Link to="/on-site-measurements">← On Site Measurements</Link>
      </p>
      <h1>Carpentry measurements</h1>
      <p style={{ color: '#475569' }}>
        Coming soon. A measurements button will be added to the Carpentry app, and submitted sessions will appear here.
      </p>
    </div>
  );
}
