import {
  type BrowserSession,
  type BrowserSessionHandle,
  type BrowserSessionOptions,
  type BrowserState,
} from '@joy-ride/browser';
import { sessionOptionDefaults } from '@joy-ride/browser/session-options';
import { defaultFocusHint } from '@joy-ride/engine/playground';
import { VehicleHint } from '../overlays/VehicleHint';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import {
  useId,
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
  /** Share keyboard ownership with a related Joy Ride dialog. */
  focusScope?: string;
};

function browserOptions({
  ref: _ref,
  overlayRoot: _root,
  className: _className,
  style: _style,
  onControlsHelp: _help,
  focusScope: _scope,
  ...options
}: JoyRideProps): BrowserSessionOptions {
  return options;
}

/** React owns the canvas and controls. The browser session owns all engine resources. */
export const createJoyRide = (
  createSession: (...args: ConstructorParameters<typeof BrowserSession>) => BrowserSession,
) => {
  const JoyRide = (props: JoyRideProps) => {
    const id = useId();
    const focusScope = props.focusScope ?? `joy-ride-${id}`;
    const options = props;
    const [focused, setFocused] = useState(false);
    const [hintDismissed, setHintDismissed] = useState(false);
    const runtimeOptions = {
      ...browserOptions(props),
      ...(props.requireFocus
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
      onFocusChange: (next: boolean) => {
        setFocused(next);
        if (next) setHintDismissed(false);
        props.onFocusChange?.(next);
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
    const presentation = useBrowserPresentation({ ...options, focusScope }, session);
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
    const focusHint =
      typeof options.requireFocus === 'object'
        ? { ...defaultFocusHint, ...options.requireFocus }
        : false;
    const displayedHint = focused ? options.hint : focusHint;
    const hint = (
      <VehicleHint
        hint={options.requireFocus ? displayedHint || false : false}
        active={!!options.requireFocus && (!focused || !hintDismissed)}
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
        overlayRoot={overlayRoot}
      />
    );
    const focusable = !!options.requireFocus || !!options.autoFocus;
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
            ? { position: 'absolute', zIndex: overlayZIndex('world'), pointerEvents: 'none' }
            : {}),
        }}
        data-jr-focus-scope={focusScope}
        data-jr-overlay={overlay ? '' : undefined}
        data-jr-play-area={focusable ? '' : undefined}
        tabIndex={overlay && !focusable ? -1 : 0}
        aria-label={
          focusable
            ? 'Joy Ride driving area. Use arrow keys or WASD to drive. Tab moves through controls and back to the page.'
            : 'Joy Ride vehicle simulation'
        }
      />
    );
    return overlay && typeof document !== 'undefined' ? (
      <>
        {createPortal(
          <>
            {content}
            {showTouchControls && !paused && (mode ?? initialMode) === 'car' && (
              <TouchControls
                focusScope={focusScope}
                onChange={(controls) => session.current?.touchChange(controls)}
              />
            )}
          </>,
          overlayRoot ?? document.body,
        )}
        {presentation.toolbar}
        {hint}
      </>
    ) : (
      <>
        {content}
        {hint}
      </>
    );
  };
  return JoyRide;
};
