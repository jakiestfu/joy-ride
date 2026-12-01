import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Controls } from '@joy-ride/engine/simulation';
import { drivePedals } from '@joy-ride/engine/input';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { Button } from '../components/ui/button';

type TouchState = {
  steer: number;
  gas: boolean;
  brake: boolean;
  boost: boolean;
  handbrake: boolean;
  attractor: boolean;
};
type TouchKey = 'gas' | 'brake' | 'boost' | 'handbrake' | 'attractor';

const initial: TouchState = {
  steer: 0,
  gas: false,
  brake: false,
  boost: false,
  handbrake: false,
  attractor: false,
};
const shell: CSSProperties = {
  position: 'fixed',
  bottom: 'calc(var(--joy-ride-controls-bottom, 0px) + max(18px, env(safe-area-inset-bottom)))',
  zIndex: overlayZIndex('controls'),
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  color: '#f4f4f0',
  fontFamily: 'Arial, sans-serif',
};
const control: CSSProperties = {
  border: '1px solid rgba(255,255,255,.38)',
  background: 'rgba(24,26,29,.84)',
  color: 'inherit',
  boxShadow: '0 4px 16px #0005',
  touchAction: 'none',
  cursor: 'pointer',
};

/** Viewport controls shown only on narrow, touch-first screens. */
export function TouchControls({ onChange }: { onChange: (controls: Controls) => void }) {
  const [visible, setVisible] = useState(false);
  const [visual, setVisual] = useState(initial);
  const value = useRef<TouchState>(initial);
  const stickPointer = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse) and (max-width: 850px)');
    const refresh = () => setVisible(query.matches);
    refresh();
    query.addEventListener('change', refresh);
    return () => query.removeEventListener('change', refresh);
  }, []);

  const update = (changes: Partial<TouchState>) => {
    const next = { ...value.current, ...changes };
    value.current = next;
    setVisual(next);
    onChangeRef.current({
      ...drivePedals(next.gas, next.brake),
      steer: next.steer,
      action: next.handbrake,
      boost: next.boost,
      attractor: next.attractor,
    });
  };

  useEffect(() => {
    const release = () => {
      stickPointer.current = null;
      value.current = initial;
      setVisual(initial);
      onChangeRef.current({ throttle: 0, steer: 0, action: false, boost: false });
    };
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('blur', release);
      release();
    };
  }, []);

  if (!visible) return null;

  const steerFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const half = rect.width / 2;
    update({
      steer: Math.max(-1, Math.min(1, (half - (event.clientX - rect.left)) / (half * 0.72))),
    });
  };
  const button = (key: TouchKey, label: string, symbol: ReactNode, gridArea: string) => (
    <Button
      type="button"
      aria-label={label}
      aria-pressed={visual[key]}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        update({ [key]: true });
      }}
      onPointerUp={(event) => {
        event.preventDefault();
        update({ [key]: false });
      }}
      onPointerCancel={() => update({ [key]: false })}
      onLostPointerCapture={() => update({ [key]: false })}
      style={{
        ...control,
        gridArea,
        width: key === 'attractor' ? '100%' : 62,
        height: key === 'attractor' ? 44 : 62,
        borderRadius: 16,
        background: visual[key] ? 'rgba(90,94,98,.96)' : control.background,
        display: 'grid',
        placeItems: 'center',
        lineHeight: 1,
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '.08em',
        textTransform: 'uppercase',
      }}
    >
      <span style={{ display: 'grid', gap: 3, justifyItems: 'center' }}>
        <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>
          {symbol}
        </span>
        {label}
      </span>
    </Button>
  );

  return (
    <div data-jr-touch-controls="" aria-label="Touch driving controls">
      <div style={{ ...shell, left: 'max(16px, env(safe-area-inset-left))' }}>
        <div
          role="slider"
          aria-label="Steering"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={Math.round(-visual.steer * 100)}
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              update({ steer: 1 });
            }
            if (event.key === 'ArrowRight') {
              event.preventDefault();
              update({ steer: -1 });
            }
          }}
          onKeyUp={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') update({ steer: 0 });
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            stickPointer.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            steerFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (stickPointer.current === event.pointerId) steerFromPointer(event);
          }}
          onPointerUp={(event) => {
            if (stickPointer.current === event.pointerId) {
              stickPointer.current = null;
              update({ steer: 0 });
            }
          }}
          onPointerCancel={() => {
            stickPointer.current = null;
            update({ steer: 0 });
          }}
          style={{
            ...control,
            width: 116,
            height: 116,
            borderRadius: '50%',
            position: 'relative',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 14,
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '.1em',
              opacity: 0.8,
            }}
          >
            STEER
          </span>
          <span
            aria-hidden="true"
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              background: '#d1d3d2',
              boxShadow: '0 2px 8px #0008',
              transform: `translateX(${-visual.steer * 27}px)`,
              pointerEvents: 'none',
            }}
          />
        </div>
      </div>
      <div
        style={{
          ...shell,
          right: 'max(16px, env(safe-area-inset-right))',
          display: 'grid',
          gridTemplateAreas: '"attractor attractor" "boost gas" "handbrake brake"',
          gap: 8,
        }}
      >
        {button('attractor', 'Attract', '◎', 'attractor')}
        {button(
          'boost',
          'Boost',
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M13.7 2 5 13h6l-.7 9L19 10h-6l.7-8Z" />
          </svg>,
          'boost',
        )}
        {button('gas', 'Gas', '↑', 'gas')}
        {button('handbrake', 'Drift', '↺', 'handbrake')}
        {button('brake', 'Brake', '↓', 'brake')}
      </div>
    </div>
  );
}
