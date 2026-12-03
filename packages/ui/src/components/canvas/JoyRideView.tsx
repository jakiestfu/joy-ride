import {
  type BrowserSession,
  type BrowserSessionHandle,
  type BrowserSessionOptions,
  type BrowserState,
} from '@joy-ride/browser';
import { sessionOptionDefaults } from '@joy-ride/browser/session-options';
import { defaultClickToStartHint } from '@joy-ride/engine/playground';
import { VehicleHint } from '../overlays/VehicleHint';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { TouchControls } from '../../input/TouchControls';
import { useBrowserPresentation } from './useBrowserPresentation';

export type JoyRideHandle = BrowserSessionHandle;
export type JoyRideState = BrowserState;
export type JoyRideProps = BrowserSessionOptions & {
  ref?: Ref<JoyRideHandle>;
  overlayRoot?: Element | ShadowRoot;
  className?: string;
  style?: CSSProperties;
  onControlsHelp?: () => void;
};

function browserOptions({
  ref: _ref,
  overlayRoot: _root,
  className: _className,
  style: _style,
  onControlsHelp: _help,
  ...options
}: JoyRideProps): BrowserSessionOptions {
  return options;
}

/** React owns the canvas and controls. The browser session owns all engine resources. */
export const createJoyRide = (
  createSession: (...args: ConstructorParameters<typeof BrowserSession>) => BrowserSession,
) => {
  const JoyRide = (props: JoyRideProps) => {
    const options = props;
    const [hasStarted, setHasStarted] = useState(!props.clickToStartHint);
    const [hintDismissed, setHintDismissed] = useState(false);
    const runtimeOptions = {
      ...browserOptions(props),
      ...(props.clickToStartHint
        ? {
            onDriveInput: () => {
              if (props.hint && (props.hint.dismiss ?? 'move') === 'move') setHintDismissed(true);
              props.onDriveInput?.();
            },
            onCarClick: (
              anchor: Parameters<NonNullable<BrowserSessionOptions['onCarClick']>>[0],
            ) => {
              if (props.hint && props.hint.dismiss === 'click') setHintDismissed(true);
              props.onCarClick?.(anchor);
            },
          }
        : {}),
      onPlayStart: () => {
        setHasStarted(true);
        setHintDismissed(false);
        props.onPlayStart?.();
      },
    };
    const {
      ref,
      overlay = sessionOptionDefaults.overlay,
      overlayRoot,
      className,
      style,
      mode,
      initialMode = sessionOptionDefaults.initialMode,
      paused = sessionOptionDefaults.paused,
      showTouchControls = sessionOptionDefaults.showTouchControls,
    } = options;
    const canvas = useRef<HTMLCanvasElement>(null);
    const session = useRef<BrowserSession | null>(null);
    const latest = useRef(runtimeOptions);
    latest.current = runtimeOptions;
    const presentation = useBrowserPresentation(options, session);
    useLayoutEffect(() => {
      if (!canvas.current) return;
      const runtime = createSession(canvas.current, latest.current, presentation.adapter);
      session.current = runtime;
      return () => {
        runtime.dispose();
        session.current = null;
      };
    }, [presentation.adapter]);
    useImperativeHandle(ref, () => session.current!.handle, []);
    useLayoutEffect(() => {
      session.current?.update(runtimeOptions);
    });
    const displayedHint = hasStarted
      ? options.hint
      : options.clickToStartHint && { ...defaultClickToStartHint, ...options.clickToStartHint };
    const startHint = options.clickToStartHint && displayedHint && (
      <VehicleHint
        key={hasStarted ? 'playing' : 'waiting'}
        hint={displayedHint}
        active={!hasStarted || !hintDismissed}
        getAnchor={() => {
          if (overlay) return session.current?.handle.getCarAnchor() ?? null;
          const rect = canvas.current?.getBoundingClientRect();
          return rect
            ? {
                x: rect.x + window.scrollX,
                y: rect.y + window.scrollY,
                width: rect.width,
                height: rect.height,
              }
            : null;
        }}
        onActivate={hasStarted ? undefined : () => session.current?.handle.startPlaying()}
        overlayRoot={overlayRoot}
      />
    );
    const content = (
      <canvas
        ref={canvas}
        className={className}
        style={{
          display: 'block',
          width: overlay ? undefined : '100%',
          height: overlay ? undefined : '100%',
          outline: 'none',
          touchAction: 'none',
          ...style,
          ...(overlay
            ? {
                position: 'absolute',
                zIndex: overlayZIndex('world'),
                pointerEvents: 'none',
              }
            : {}),
        }}
        onClick={() => {
          if (!overlay && !hasStarted && options.clickToStartHint)
            session.current?.handle.startPlaying();
        }}
        data-jr-overlay={overlay ? '' : undefined}
        data-jr-play-area={options.clickToStartHint ? '' : undefined}
        tabIndex={overlay && !(hasStarted && options.clickToStartHint) ? -1 : 0}
        aria-label={
          options.clickToStartHint
            ? 'Joy Ride driving area. Use arrow keys or WASD to drive. Tab returns to the page.'
            : 'Joy Ride vehicle simulation'
        }
      />
    );
    return overlay && typeof document !== 'undefined' ? (
      <>
        {createPortal(
          <>
            {content}
            {hasStarted && showTouchControls && !paused && (mode ?? initialMode) === 'car' && (
              <TouchControls onChange={(controls) => session.current?.touchChange(controls)} />
            )}
          </>,
          overlayRoot ?? document.body,
        )}
        {presentation.toolbar}
        {startHint}
      </>
    ) : (
      <>
        {content}
        {startHint}
      </>
    );
  };
  return JoyRide;
};
