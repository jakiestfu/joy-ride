import {
  type BrowserSession,
  type BrowserSessionHandle,
  type BrowserSessionOptions,
  type BrowserState,
} from '@joy-ride/browser';
import { sessionOptionDefaults } from '@joy-ride/browser/session-options';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react';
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
    const runtimeOptions = browserOptions(props);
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
        data-jr-overlay={overlay ? '' : undefined}
        tabIndex={overlay ? -1 : 0}
        aria-label="Joy Ride vehicle simulation"
      />
    );
    return overlay && typeof document !== 'undefined' ? (
      <>
        {createPortal(
          <>
            {content}
            {showTouchControls && !paused && (mode ?? initialMode) === 'car' && (
              <TouchControls onChange={(controls) => session.current?.touchChange(controls)} />
            )}
          </>,
          overlayRoot ?? document.body,
        )}
        {presentation.toolbar}
      </>
    ) : (
      content
    );
  };
  return JoyRide;
};
