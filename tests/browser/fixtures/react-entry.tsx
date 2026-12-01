import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { JoyRide, type MountOptions, type RideController } from '@joy-ride/embed/react';

const options: MountOptions = {
  persist: { vehicle: false, audio: false },
  game: { masterVolume: 0, hint: { text: 'React is ready' } },
  entry: { target: '#arrival', approach: { angleRad: 0, distancePx: 240, fadeFraction: 0.5 } },
};

const Fixture = () => {
  const [mounted, setMounted] = useState(true);
  const [quality, setQuality] = useState<'low' | 'medium'>('medium');
  const [ready, setReady] = useState(0);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState('');
  const ride = useRef<RideController | null>(null);
  return (
    <main style={{ fontFamily: 'sans-serif', padding: 32, minHeight: '90vh' }}>
      <h1>Native React integration</h1>
      <p>Strict Mode, arrival, live updates, and cleanup with the real engine.</p>
      <button onClick={() => setMounted((value) => !value)}>
        {mounted ? 'Unmount game' : 'Mount game'}
      </button>{' '}
      <button onClick={() => setQuality((value) => (value === 'medium' ? 'low' : 'medium'))}>
        Change settings
      </button>{' '}
      <button onClick={() => ride.current?.openConfigure()}>Open vehicle dialog</button>{' '}
      <button
        onClick={() =>
          setSnapshot(
            JSON.stringify({ state: ride.current?.state, anchor: ride.current?.getCarAnchor() }),
          )
        }
      >
        Inspect game
      </button>
      <p role="status">
        Ready callbacks: {ready}; quality: {quality}; mounted: {String(mounted)}
      </p>
      <p role="alert">{error}</p>
      <pre>{snapshot}</pre>
      <div
        id="arrival"
        style={{ position: 'absolute', left: '50%', top: '55%', width: 1, height: 1 }}
      />
      {mounted && (
        <JoyRide
          ref={ride}
          initialOptions={options}
          settings={{ game: { quality } }}
          onReady={() => setReady((value) => value + 1)}
          onError={(failure) => setError(String(failure))}
        />
      )}
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Fixture />
  </StrictMode>,
);
