import React, { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  audioSetNames,
  resolveSoundUrl,
  soundCatalog,
  soundIds,
  type SoundId,
} from '../../../packages/game/src/audio/sound-bank';
import './audio.css';

type Category = 'Impacts' | 'Tools' | 'Explosions' | 'Continuous' | 'Powers';
const labels: Record<SoundId, string> = {
  'collision-soft': 'Soft collision',
  'collision-medium': 'Medium collision',
  'collision-hard': 'Hard collision',
  crush: 'Crush',
  'burning-fire': 'Burning fire',
  'tire-screech': 'Tire screech',
  'machine-gun': 'Machine gun',
  'bullet-ricochet-1': 'Ricochet 01',
  'bullet-ricochet-2': 'Ricochet 02',
  'bullet-ricochet-3': 'Ricochet 03',
  'rocket-launch': 'Rocket launch',
  'rocket-explosion': 'Rocket explosion',
  'combustible-explosion': 'Combustible explosion',
  'electric-charge': 'Electric charge',
  'electric-bolt': 'Electric bolt',
  'ghost-mode': 'Ghost mode',
  attractor: 'Attractor',
  flamethrower: 'Flamethrower',
  boost: 'Boost',
};
const categories: Record<SoundId, Category> = {
  'collision-soft': 'Impacts',
  'collision-medium': 'Impacts',
  'collision-hard': 'Impacts',
  crush: 'Impacts',
  'burning-fire': 'Continuous',
  'tire-screech': 'Continuous',
  'machine-gun': 'Tools',
  'bullet-ricochet-1': 'Tools',
  'bullet-ricochet-2': 'Tools',
  'bullet-ricochet-3': 'Tools',
  'rocket-launch': 'Explosions',
  'rocket-explosion': 'Explosions',
  'combustible-explosion': 'Explosions',
  'electric-charge': 'Powers',
  'electric-bolt': 'Powers',
  'ghost-mode': 'Powers',
  attractor: 'Powers',
  flamethrower: 'Tools',
  boost: 'Powers',
};
const categoryNames = [
  'All sounds',
  'Impacts',
  'Tools',
  'Explosions',
  'Continuous',
  'Powers',
] as const;

function App() {
  const [category, setCategory] = useState<(typeof categoryNames)[number]>('All sounds');
  const [selected, setSelected] = useState<SoundId>('collision-hard');
  const [audioSet, setAudioSet] = useState('default');
  const defaultUrl = soundCatalog[selected].url;
  const selectedUrl = resolveSoundUrl(selected, audioSet);
  const fallback = audioSet !== 'default' && selectedUrl === defaultUrl;

  return (
    <main className="audio-page">
      <header className="audio-header">
        <a className="brand" href="/">
          JOY RIDE <span> / SOUND LAB</span>
        </a>
        <span className="lab-badge">
          <i /> GAME AUDIO
        </span>
      </header>
      <section className="hero">
        <div className="eyebrow">FILE BASED AUDIO</div>
        <h1>
          Choose the sound.
          <br />
          <em>Keep the physics.</em>
        </h1>
        <p>
          Every effect is an audio file. A set can replace any number of sounds; missing files use
          the default set. Engine and horn still respond to driving in real time.
        </p>
        <div className="hero-stats">
          <div>
            <strong>{soundIds.length}</strong>
            <span>file effects</span>
          </div>
          <div>
            <strong>{audioSetNames.length}</strong>
            <span>audio sets</span>
          </div>
        </div>
      </section>
      <section className="lab">
        <div className="lab-top">
          <div>
            <span className="eyebrow">THE LISTENING ROOM</span>
            <h2>Explore the sounds</h2>
          </div>
          <label className="audio-set-picker">
            Audio set
            <select value={audioSet} onChange={(event) => setAudioSet(event.target.value)}>
              {audioSetNames.map((set) => (
                <option key={set} value={set}>
                  {set}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="filters" role="group" aria-label="Sound category">
          {categoryNames.map((name) => (
            <button
              key={name}
              className={category === name ? 'active' : ''}
              onClick={() => {
                setCategory(name);
                if (name !== 'All sounds' && categories[selected] !== name)
                  setSelected(soundIds.find((id) => categories[id] === name)!);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="lab-grid">
          <nav className="clip-list" aria-label="Effects">
            {soundIds
              .filter((id) => category === 'All sounds' || categories[id] === category)
              .map((id, index) => (
                <button
                  key={id}
                  className={selected === id ? 'clip active' : 'clip'}
                  onClick={() => setSelected(id)}
                >
                  <span className="clip-number">{String(index + 1).padStart(2, '0')}</span>
                  <span className="clip-copy">
                    <strong>{labels[id]}</strong>
                    <small>{categories[id]}</small>
                  </span>
                  <span className="clip-arrow">↗</span>
                </button>
              ))}
          </nav>
          <article className="detail">
            <div className="detail-heading">
              <div>
                <span className="eyebrow">
                  {categories[selected].toUpperCase()} / {selected.toUpperCase()}
                </span>
                <h3>{labels[selected]}</h3>
                <p>
                  File: audio/{audioSet}/{selected}.mp3{fallback ? ' (using default)' : ''}
                </p>
              </div>
            </div>
            <div className="player-grid">
              <div className="player original">
                <div className="player-top">
                  <span>DEFAULT SET</span>
                  <span>MP3</span>
                </div>
                <audio
                  key={`default-${selected}`}
                  controls
                  preload="none"
                  src={defaultUrl}
                  aria-label={`Play default ${labels[selected]}`}
                />
              </div>
              <div className="player synthetic">
                <div className="player-top">
                  <span>
                    {audioSet.toUpperCase()} SET{fallback ? ' · DEFAULT FALLBACK' : ''}
                  </span>
                  <span>MP3</span>
                </div>
                <audio
                  key={`${audioSet}-${selected}`}
                  controls
                  preload="none"
                  src={selectedUrl}
                  aria-label={`Play ${audioSet} ${labels[selected]}`}
                />
              </div>
            </div>
            <div className="recipe-note">
              <span>LOCATION</span>
              <p>
                packages/game/src/assets/audio/{audioSet}/{selected}.mp3
              </p>
              <small>
                Place a same-named MP3 in another set folder to replace this sound. An absent file
                uses audio/default/{selected}.mp3.
              </small>
            </div>
          </article>
        </div>
      </section>
      <footer className="audio-footer">
        <span>JOY RIDE / SOUND LAB</span>
        <span>Audio files with per-effect fallback.</span>
      </footer>
    </main>
  );
}

const root =
  (import.meta.hot?.data.root as Root | undefined) ?? createRoot(document.getElementById('root')!);
root.render(<App />);
if (import.meta.hot) import.meta.hot.data.root = root;
