import type { CarAnchor } from '@joy-ride/browser';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { defaultVehicleHint, type VehicleHintOptions } from '@joy-ride/engine/playground';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

const fadeMs = 350;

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
  const wanted = active && hint !== false;
  const text = hint ? (hint.text ?? defaultVehicleHint.text) : '';
  const placement = hint ? (hint.placement ?? defaultVehicleHint.placement) : 'bottom';
  const delay = hint ? (hint.showAfter ?? defaultVehicleHint.showAfter) : 0;
  const [displayed, setDisplayed] = useState<VehicleHintOptions | null>(null);
  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;
  const [visible, setVisible] = useState(false);
  const [anchor, setAnchor] = useState<CarAnchor | null>(null);
  const [available, setAvailable] = useState(false);
  const availableRef = useRef(false);
  const getAnchorRef = useRef(getAnchor);
  const lastAnchor = useRef<CarAnchor | null>(null);
  getAnchorRef.current = getAnchor;
  const present = displayed !== null;

  useEffect(() => {
    if (!wanted && !present) return;
    let frame = 0;
    const update = () => {
      const next = getAnchorRef.current();
      if (!!next !== availableRef.current) {
        availableRef.current = !!next;
        setAvailable(!!next);
      }
      const current = lastAnchor.current;
      if (
        next &&
        (current?.x !== next.x ||
          current?.y !== next.y ||
          current?.width !== next.width ||
          current?.height !== next.height)
      ) {
        lastAnchor.current = next;
        setAnchor(next);
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [wanted, present]);

  useEffect(() => {
    let timer = 0,
      firstFrame = 0,
      secondFrame = 0;
    if (!wanted || !availableRef.current) {
      setVisible(false);
      timer = window.setTimeout(() => setDisplayed(null), fadeMs);
    } else {
      const previous = displayedRef.current;
      const replace = previous && (previous.text !== text || previous.placement !== placement);
      const show = () => {
        setDisplayed({ text, placement });
        timer = window.setTimeout(() => {
          // Paint the hidden label before starting its opacity transition.
          firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(() => setVisible(true));
          });
        }, delay);
      };
      if (replace) {
        setVisible(false);
        timer = window.setTimeout(show, fadeMs);
      } else show();
    }
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [wanted, available, text, placement, delay]);

  if (!displayed || !anchor || typeof document === 'undefined') return null;
  const centerX = anchor.x + anchor.width / 2;
  const centerY = anchor.y + anchor.height / 2;
  const gap = 24;
  const position =
    displayed.placement === 'top'
      ? { left: centerX, top: anchor.y - gap }
      : displayed.placement === 'left'
        ? { left: anchor.x - gap, top: centerY }
        : displayed.placement === 'right'
          ? { left: anchor.x + anchor.width + gap, top: centerY }
          : { left: centerX, top: anchor.y + anchor.height + gap };
  return createPortal(
    <p
      className="jr-vehicle-hint"
      data-placement={displayed.placement}
      data-visible={visible ? '' : undefined}
      data-jr-ui=""
      role="note"
      aria-hidden={!visible}
      aria-label={displayed.text}
      style={
        {
          ...position,
          '--jr-hint-fade-duration': `${fadeMs}ms`,
          zIndex: overlayZIndex('controls'),
        } as CSSProperties
      }
    >
      <span className="jr-vehicle-hint-text">{displayed.text}</span>
    </p>,
    overlayRoot ?? document.body,
  );
}
