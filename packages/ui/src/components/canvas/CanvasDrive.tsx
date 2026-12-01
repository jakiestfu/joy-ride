import type { CoreOptionsPatch } from '@joy-ride/engine/playground';
import {
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type Ref,
} from 'react';
import {
  CanvasWorld,
  type CanvasLevel,
  type CanvasWorldFrame,
  type CanvasWorldOptions,
} from '@joy-ride/engine';

export type CanvasDriveProps = CoreOptionsPatch & {
  level: CanvasLevel;
  ref?: Ref<CanvasWorld>;
  className?: string;
  style?: CSSProperties;
  muted?: boolean;
  paused?: boolean;
  safeArea?: CanvasWorldOptions['safeArea'];
  onFrame?: (frame: CanvasWorldFrame) => void;
};
/** One visible canvas. Host controls stay ordinary React UI. */
export function CanvasDrive({ ref, ...props }: CanvasDriveProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null),
    runtimeRef = useRef<CanvasWorld | null>(null),
    live = useRef(props);
  const appliedLevel = useRef(props.level);
  live.current = props;
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let lastReport = 0;
    const runtime: CanvasWorld = new CanvasWorld(canvas, live.current.level, {
      ...live.current,
      onPresent: (_ctx, frame) => {
        runtime.renderer.setCameraFrame(runtime.getSafeViewport());
        if (frame.time - lastReport > 200) {
          lastReport = frame.time;
          live.current.onFrame?.(frame);
        }
      },
    });
    runtimeRef.current = runtime;
    return () => {
      runtimeRef.current = null;
      runtime.dispose();
    };
  }, []);
  useImperativeHandle(ref, () => runtimeRef.current!);
  useEffect(() => {
    if (appliedLevel.current !== props.level) {
      runtimeRef.current?.setLevel(props.level);
      appliedLevel.current = props.level;
    }
  }, [props.level]);
  useEffect(() => {
    runtimeRef.current?.setMuted(props.muted ?? true);
  }, [props.muted]);
  useEffect(() => {
    runtimeRef.current?.setPaused(props.paused ?? false);
  }, [props.paused]);
  useEffect(() => {
    runtimeRef.current?.setSafeArea(props.safeArea ?? {});
  }, [props.safeArea]);
  useEffect(() => {
    runtimeRef.current?.updateSettings(live.current);
  });
  return (
    <canvas
      ref={canvasRef}
      className={props.className}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        touchAction: 'none',
        outline: 'none',
        ...props.style,
      }}
      aria-label="Canvas driving world. Click to drive. WASD steer, Space drift, Shift boost. 2 machine guns, 3 flames, 4 rockets. Number keys activate the vehicle’s assigned slots."
    />
  );
}
