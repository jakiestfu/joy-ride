import { Button } from '@joy-ride/ui/controls';
import { Tabs, TabsList, TabsTrigger } from '@joy-ride/ui/controls';
import { useEffect, useRef, useState } from 'react';
import { CanvasTutorial, type TutorialSnapshot } from '@joy-ride/game/tutorial';
import { vehicleReadout } from '@joy-ride/game/vehicles';
import { TouchControls } from '@joy-ride/ui';
import { JoyRideLogo } from '@joy-ride/ui';
import { CaretRightIcon, SpeakerHighIcon, SpeakerSlashIcon } from '@phosphor-icons/react';
import { ThemeToggle } from './components/ThemeToggle';
import { useDemoTheme } from './theme';
import { createDrivingLessons, learningLevel } from './learn-lessons';
import './styles.css';
import './learn.css';

const names = [
  'Welcome',
  'Drive',
  'Drift',
  'Donut',
  'Burnout',
  'Boost',
  'Guns',
  'Flames',
  'Rockets',
  'Paint',
  'Collect',
  'Oil',
  'Ghost',
  'Go play',
];

export function LearnPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const lessonBar = useRef<HTMLElement>(null);
  const host = useRef<CanvasTutorial | null>(null);
  const hudDescription = useRef<HTMLOutputElement>(null);
  const progressDescription = useRef<HTMLProgressElement>(null);
  const [steps] = useState(createDrivingLessons);
  const [theme, toggleTheme] = useDemoTheme();
  const initialTheme = useRef(theme);
  const [state, setState] = useState<TutorialSnapshot | null>(null);
  const [muted, setMuted] = useState(true);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    if (!canvas.current) return;
    let instance: CanvasTutorial;
    let lastHudDescription = 0;
    const touchLayout = window.matchMedia('(pointer: coarse) and (max-width: 850px)');
    try {
      instance = new CanvasTutorial(canvas.current, {
        level: learningLevel,
        steps,
        theme: initialTheme.current,
        placement: 'split',
        continueOnHorn: true,
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        onChange: (next) =>
          setState((previous) => {
            // Canvas owns animated progress; React only needs lesson/lifecycle changes.
            if (
              previous &&
              previous.index === next.index &&
              previous.phase === next.phase &&
              previous.error === next.error &&
              previous.results.every((result, i) => result === next.results[i])
            )
              return previous;
            return next;
          }),
        onOverlay: (_ctx, frame) => {
          const runtime = host.current?.runtime;
          if (!runtime) return;
          if (frame.time - lastHudDescription >= 250 && hudDescription.current) {
            const data = vehicleReadout(
              runtime.world.primaryVehicle,
              runtime.sound,
              runtime.world.points,
              runtime.world.totalPoints,
            );
            hudDescription.current.textContent = `${Math.round(data.speed)} MPH, ${Math.round(data.rpm ?? 0)} RPM, gear ${data.gear}, ${Math.round(data.hp ?? 0)} health, ${frame.fps} FPS`;
            lastHudDescription = frame.time;
            if (progressDescription.current)
              progressDescription.current.value = host.current?.tutorial.snapshot.progress ?? 0;
          }
        },
        onCallout: (layout) => {
          const element = controls.current;
          if (!element) return;
          element.style.opacity = String(layout?.opacity ?? 0);
          element.style.pointerEvents = layout && layout.opacity >= 0.99 ? 'auto' : 'none';
          if (layout) {
            element.style.transform = `translate(${layout.left + 20}px, ${layout.controlsTop}px)`;
            element.style.width = `${layout.width - 40}px`;
          }
        },
        world: {
          muted: true,
          pauseShortcut: false,
          onPresent: () => {
            const runtime = host.current?.runtime;
            if (!runtime) return;
            const narrow = runtime.canvas.clientWidth < 760;
            runtime.setViewScale(narrow ? 0.65 : 1);
            const { x, y, width, height: safeHeight } = runtime.getSafeViewport();
            const height = Math.max(0, safeHeight - (touchLayout.matches ? 194 : 0));
            runtime.renderer.setCameraFrame(
              narrow
                ? {
                    x: x + width * 0.5,
                    y: y + height * 0.48,
                    width: width * 0.5,
                    height: height * 0.52,
                  }
                : { x, y, width: width / 2, height },
            );
          },
        },
      });
      host.current = instance;
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    const updateSafeArea = () => {
      const bottom = lessonBar.current?.offsetHeight ?? 0;
      instance.runtime.setSafeArea({ bottom });
      lessonBar.current?.parentElement?.style.setProperty('--learn-footer-height', `${bottom}px`);
    };
    updateSafeArea();
    const barResize = new ResizeObserver(updateSafeArea);
    if (lessonBar.current) barResize.observe(lessonBar.current);
    return () => {
      barResize.disconnect();
      host.current = null;
      instance.dispose();
    };
  }, [steps]);
  useEffect(() => {
    host.current?.setTheme(theme);
  }, [theme]);
  const current = steps[state?.index ?? 0];
  const active = state?.phase === 'active';
  const completed = state?.phase === 'completed';
  const complete = state?.phase === 'complete';
  const seek = (index: number) => {
    host.current?.runtime.setPaused(false);
    host.current?.tutorial.goTo(index);
    host.current?.runtime.focus();
  };
  const advance = () => {
    if (!completed) host.current?.tutorial.skip();
    else host.current?.tutorial.continue();
    host.current?.runtime.focus();
  };
  const touchAction = (
    {
      'machine-guns': 'machineGun',
      flames: 'flamethrower',
      rockets: 'rocket',
      oil: 'eject',
      ghost: 'ghost',
    } as const
  )[current.id as 'machine-guns' | 'flames' | 'rockets' | 'oil' | 'ghost'];
  return (
    <main className="joy-home learn-page" data-jr-theme={theme}>
      <header className="learn-header">
        <a href={import.meta.env.BASE_URL} aria-label="Joy Ride home">
          <JoyRideLogo className="home-brand-logo" aria-hidden="true" />
        </a>
        <nav aria-label="Lesson controls">
          <Button
            variant="outline"
            type="button"
            size="icon"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title={muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={!muted}
            onClick={() => {
              setMuted(!muted);
              host.current?.runtime.setMuted(!muted);
              host.current?.runtime.focus();
            }}
          >
            {muted ? (
              <SpeakerSlashIcon size={18} aria-hidden="true" />
            ) : (
              <SpeakerHighIcon size={18} aria-hidden="true" />
            )}
          </Button>
          <ThemeToggle
            theme={theme}
            onClick={() => {
              toggleTheme();
              host.current?.runtime.focus();
            }}
          />
        </nav>
      </header>
      <section className="learn-stage" aria-label="Interactive driving lesson">
        <canvas
          ref={canvas}
          aria-label="Tutorial driving world. Click to drive. WASD or arrows steer, Space handbrake, Shift boost, 1 oil, 2 guns, 3 flames, 4 rockets, 5 ghost. H honks to continue completed lessons."
          onKeyDown={(event) => {
            if (event.key === 'Enter' && completed) {
              event.preventDefault();
              advance();
            }
          }}
        />
        <div ref={controls} className="learn-callout-controls" hidden={!!failure || !!state?.error}>
          {complete ? (
            <button
              className="learn-primary"
              onClick={() => {
                host.current?.runtime.setPaused(false);
                host.current?.tutorial.restart();
                host.current?.runtime.focus();
              }}
            >
              Play again
            </button>
          ) : (
            <>
              <button
                className={`learn-advance ${completed ? 'learn-primary' : 'learn-skip'}`}
                data-completed={completed}
                aria-label={completed ? 'Continue' : 'Skip'}
                aria-keyshortcuts={completed ? 'H Enter' : undefined}
                title={completed ? 'Continue, or honk with H' : undefined}
                disabled={!active && !completed}
                onClick={advance}
              >
                <span className="learn-advance-skip" aria-hidden="true">
                  Skip
                </span>
                <span className="learn-advance-continue" aria-hidden="true">
                  Continue <CaretRightIcon size={12} weight="bold" />
                </span>
              </button>
              {current.action && !completed && (
                <button disabled={!active} onClick={() => seek(state?.index ?? 0)}>
                  Restart
                </button>
              )}
            </>
          )}
        </div>
        {(failure || state?.error) && (
          <div className="learn-overlay" role="alert">
            <h2>Couldn’t start this lesson.</h2>
            <p>{failure || state?.error}</p>
            <button onClick={() => seek(state?.index ?? 0)}>Try again</button>
          </div>
        )}
        {touchAction && (
          <button
            className="learn-touch-action"
            disabled={!active}
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              host.current?.runtime.setAction(touchAction, true);
            }}
            onPointerUp={() => host.current?.runtime.setAction(touchAction, false)}
            onPointerCancel={() => host.current?.runtime.setAction(touchAction, false)}
            onLostPointerCapture={() => host.current?.runtime.setAction(touchAction, false)}
          >
            Hold: {names[state?.index ?? 0]}
          </button>
        )}
      </section>
      <footer
        ref={lessonBar}
        className="learn-footer"
        style={{
          backgroundColor: theme === 'dark' ? '#171717' : '#ffffff',
        }}
      >
        <Tabs
          value={steps[state?.index ?? 0]?.id}
          onValueChange={(id) => seek(steps.findIndex((step) => step.id === id))}
        >
          <TabsList
            id="learn-sequence"
            aria-label="Tutorial steps"
            className="w-full justify-start overflow-x-auto"
          >
            {steps.map((step, index) => (
              <TabsTrigger
                key={step.id}
                value={step.id}
                className="flex-none"
                aria-current={state?.index === index && !complete ? 'step' : undefined}
              >
                {state?.results[index] === 'completed' ? '✓ ' : ''}
                {names[index]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </footer>
      <output
        ref={hudDescription}
        className="learn-sr-only"
        aria-label="Driving readouts"
        aria-live="off"
      />
      <div className="learn-sr-only" aria-live="polite" aria-atomic="true">
        {complete
          ? 'Tutorial complete. Keep driving, or replay a lesson.'
          : completed
            ? `${current.title}. Goal complete. Continue, or honk with H.`
            : `${current.title}. ${current.body} ${current.keys?.join(', ') ?? ''}`}
      </div>
      {current.action && (
        <progress
          ref={progressDescription}
          className="learn-sr-only"
          max={1}
          value={state?.progress ?? 0}
          aria-label={current.action.label}
        />
      )}
      <TouchControls onChange={(input) => host.current?.runtime.setControls(input)} />
    </main>
  );
}
