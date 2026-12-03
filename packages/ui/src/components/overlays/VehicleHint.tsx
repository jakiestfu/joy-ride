import type { CarAnchor } from '@joy-ride/browser';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { defaultVehicleHint, type VehicleHintOptions } from '@joy-ride/engine/playground';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export function VehicleHint({
  hint,
  active,
  getAnchor,
  overlayRoot,
}: {
  hint: false | VehicleHintOptions;
  active: boolean;
  getAnchor: () => CarAnchor | null;
  overlayRoot?: Element | ShadowRoot;
}) {
  const [visible, setVisible] = useState(false);
  const [anchor, setAnchor] = useState<CarAnchor | null>(null);
  const getAnchorRef = useRef(getAnchor);
  const lastAnchor = useRef<CarAnchor | null>(null);
  getAnchorRef.current = getAnchor;
  const enabled = hint !== false;
  const showAfter = hint ? hint.showAfter : undefined;
  const placement = hint ? (hint.placement ?? defaultVehicleHint.placement) : 'bottom';

  useEffect(() => {
    if (!active || !enabled) {
      setVisible(false);
      return;
    }
    lastAnchor.current = getAnchorRef.current();
    setAnchor(lastAnchor.current);
    setVisible(false);
    const delay = showAfter ?? defaultVehicleHint.showAfter;
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, enabled, showAfter]);

  useEffect(() => {
    if (!visible) return;
    let frame = 0;
    const update = () => {
      const next = getAnchorRef.current();
      const current = lastAnchor.current;
      if (
        current?.x !== next?.x ||
        current?.y !== next?.y ||
        current?.width !== next?.width ||
        current?.height !== next?.height
      ) {
        lastAnchor.current = next;
        setAnchor(next);
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [visible]);

  if (!hint || !anchor || typeof document === 'undefined') return null;
  const x = anchor.x;
  const y = anchor.y;
  const centerX = x + anchor.width / 2;
  const centerY = y + anchor.height / 2;
  const gap = 24;
  const position =
    placement === 'top'
      ? { left: centerX, top: y - gap }
      : placement === 'left'
        ? { left: x - gap, top: centerY }
        : placement === 'right'
          ? { left: x + anchor.width + gap, top: centerY }
          : { left: centerX, top: y + anchor.height + gap };
  return createPortal(
    <p
      className="jr-vehicle-hint"
      data-placement={placement}
      data-visible={visible && active ? '' : undefined}
      data-jr-ui=""
      role="note"
      aria-hidden={!visible || !active}
      aria-label={hint.text ?? 'Use the arrow keys to drive'}
      style={{ ...position, zIndex: overlayZIndex('controls') } as CSSProperties}
    >
      <span className="jr-vehicle-hint-text">{hint.text ?? defaultVehicleHint.text}</span>
    </p>,
    overlayRoot ?? document.body,
  );
}
