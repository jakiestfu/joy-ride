import { useEffect, useRef, useState, type SVGProps } from 'react';
import { joyRideLogo } from '../../brand/logo';
import { logoHoverCuts, logoHoverMotion } from '../../brand/logo-motion';

export type JoyRideLogoProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & {
  /** Let a larger surface, such as the pause menu, own the hover state. */
  hovered?: boolean;
  breakable?: boolean;
  /** Play one twitch sequence when this logo enters the page. Reduced motion stays still. */
  animateOnEnter?: boolean;
};

/** Shared vector artwork with subtle, snapped poses for the whole hover. */
export function JoyRideLogo({
  hovered,
  breakable = false,
  animateOnEnter = false,
  ...props
}: JoyRideLogoProps) {
  const logo = useRef<SVGSVGElement>(null);
  const [inside, setInside] = useState(false);
  const [entering, setEntering] = useState(animateOnEnter);
  const active = (hovered ?? inside) || entering;
  useEffect(() => {
    setEntering(animateOnEnter);
    if (!animateOnEnter) return;
    const timer = window.setTimeout(() => setEntering(false), 1000);
    return () => window.clearTimeout(timer);
  }, [animateOnEnter]);
  useEffect(() => {
    const element = logo.current;
    if (!element || !active) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const seed = Math.floor(Math.random() * 0x100000000);
    const started = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      if (media.matches) {
        element.style.removeProperty('transform');
        return;
      }
      const age = performance.now() - started;
      const elapsed = age % 1000;
      const motion = logoHoverMotion(elapsed, seed + Math.floor(age / 1000));
      if (motion)
        element.style.transform = `translate(${motion.x * 0.28}px, ${motion.y * 0.28}px) rotate(${motion.rotation}rad)`;
      const next = logoHoverCuts.find((time) => time > elapsed) ?? 1000;
      timer = setTimeout(tick, Math.max(1, next - elapsed));
    };
    tick();
    media.addEventListener('change', tick);
    return () => {
      clearTimeout(timer);
      element.style.removeProperty('transform');
      media.removeEventListener('change', tick);
    };
  }, [active]);
  return (
    <svg
      {...props}
      ref={logo}
      viewBox={joyRideLogo.viewBox}
      role={props.role ?? 'img'}
      aria-label={props['aria-label'] ?? 'Joy Ride'}
      data-jr-breakable={breakable || undefined}
      data-jr-combustible={breakable || undefined}
      style={{ overflow: 'visible', transformOrigin: 'center', ...props.style }}
      onPointerEnter={(event) => {
        setInside(true);
        props.onPointerEnter?.(event);
      }}
      onPointerLeave={(event) => {
        setInside(false);
        props.onPointerLeave?.(event);
      }}
    >
      <path d={joyRideLogo.wordmarkPath} fill="currentColor" fillRule="evenodd" />
      <path
        d={joyRideLogo.crownPath}
        fill="var(--joy-logo-accent, var(--drive-accent, #d63228))"
        fillRule="evenodd"
      />
    </svg>
  );
}
