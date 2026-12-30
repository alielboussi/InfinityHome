import React from 'react';
import {
  isFirebaseEmulatorMode,
  isLocalhostLiveDataMode,
} from '../utils/firebaseEmulatorMode.js';

const bar = {
  position: 'fixed',
  top: 0,
  left: 0,
  zIndex: 2147483647,
  width: '100%',
  textAlign: 'center',
  fontWeight: 700,
  letterSpacing: '0.04em',
  fontSize: 13,
  padding: '8px 12px',
  color: '#111',
};

export default function EnvironmentBanner() {
  if (isFirebaseEmulatorMode()) {
    return (
      <div role="status" style={{ ...bar, background: '#ffe566' }}>
        TEST ENVIRONMENT — LOCAL DATA ONLY
      </div>
    );
  }
  if (isLocalhostLiveDataMode()) {
    return (
      <div role="alert" style={{ ...bar, background: '#ff6b6b', color: '#fff' }}>
        WARNING — LOCALHOST IS USING LIVE PRODUCTION DATA
      </div>
    );
  }
  return null;
}
