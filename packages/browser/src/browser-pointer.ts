import {
  magnitude,
  minus,
  plus,
  times,
  v,
  type Vec2,
  type Simulation,
} from '@joy-ride/engine/simulation';
import type { Renderer } from '@joy-ride/engine/rendering';
import { maskDocumentBounds, maskOverlapsRect, type DomCollisions } from '@joy-ride/engine/physics';
import type { GameWorld } from '@joy-ride/engine/engine';
import type { VehicleEntity } from '@joy-ride/engine/vehicles';
import type { BrowserSessionOptions, CarAnchor } from './contracts';
import type { BrowserResources } from './browser-runtime';

type PaintedVehicle = {
  mask: ReturnType<DomCollisions['vehicleMask']>;
  shape: Parameters<typeof maskOverlapsRect>[1];
};
type PointerOptions = Pick<
  BrowserSessionOptions,
  'overlay' | 'showVehicle' | 'paused' | 'canPlaceManually' | 'showToolbar' | 'onCarClick'
>;
type PointerScene = {
  canvas: HTMLCanvasElement;
  sim: Simulation;
  renderer: Renderer;
  collisions: DomCollisions;
  game: GameWorld;
};
type PointerHost = {
  options: () => PointerOptions;
  paintedCar: (sim?: Simulation | null) => PaintedVehicle | null;
  toolbar?: () => HTMLElement | null | undefined;
  beginPlacement: () => void;
  activity?: () => void;
  hasFocus?: () => boolean;
  carClicked: (anchor: CarAnchor) => void;
};

/** Owns pointer capture, placement, hit tests, hover presentation and cursor cleanup. */
export function createBrowserPointer(
  { canvas, sim, renderer, collisions, game }: PointerScene,
  host: PointerHost,
) {
  let drag: { pointerId: number; local: Vec2; start: Vec2; current: Vec2 } | null = null;
  type ManualPlacement = {
    pointerId: number;
    target: Element | null;
    startClient: Vec2;
    grabOffset: Vec2;
    startAngle: number;
    pointerAngle: number;
    polarRotation: boolean;
    mode: 'move' | 'rotate';
    moved: boolean;
    touch: boolean;
    marker?: VehicleEntity;
    lastTime: number;
  };
  let manual: ManualPlacement | null = null;
  let suppressClick = false;
  let suppressClickTimer = 0;
  let previousCursor = '';
  const clearManual = () => {
    if (manual?.target) {
      try {
        manual.target.releasePointerCapture(manual.pointerId);
      } catch {
        /* Pointer capture may already have ended. */
      }
    }
    if (manual?.moved) {
      sim.body.velocity = v();
      sim.body.spin = 0;
      document.documentElement.style.cursor = previousCursor;
    }
    manual = null;
  };
  const pointerDocument = (event: { clientX: number; clientY: number }) => {
    return renderer.documentFromViewport(v(event.clientX, event.clientY));
  };
  const paintedHit = (event: { clientX: number; clientY: number }) => {
    if (!host.options().showVehicle) return null;
    const painted = host.paintedCar();
    if (!painted) return null;
    const point = pointerDocument(event);
    return maskOverlapsRect(painted.mask.alpha, painted.shape, {
      x: point.x - 2,
      y: point.y - 2,
      width: 4,
      height: 4,
    })
      ? painted
      : null;
  };
  let markerHover = false;
  let markerCursor = '';
  let hoveringCar = false;
  let carCursorOwned = false;
  const setCarCursor = (onCar: boolean) => {
    if (onCar === carCursorOwned) return;
    if (onCar) {
      hoverCursorBefore = document.documentElement.style.cursor;
      document.documentElement.style.cursor = 'pointer';
    } else if (document.documentElement.style.cursor === 'pointer') {
      document.documentElement.style.cursor = hoverCursorBefore;
    }
    carCursorOwned = onCar;
  };
  let hoveredVehicle: VehicleEntity | null = null;
  let hoverCursorBefore = '';
  let hoverHideTimer = 0;
  let hoverPointer: Vec2 | null = null;
  const setToolbarVisible = (visible: boolean) => {
    const toolbar = host.toolbar?.();
    if (!toolbar) return;
    visible =
      (visible || !!host.hasFocus?.()) &&
      !!host.options().showToolbar &&
      !host.options().paused &&
      !manual?.moved &&
      !document.querySelector('[data-jr-popover-host]');
    const value = visible ? 'true' : 'false';
    if (toolbar.dataset.visible !== value) toolbar.dataset.visible = value;
    // Keep focus on an opening dialog's trigger until the dialog receives it.
    const inert = !visible && !(host.hasFocus?.() && toolbar.matches(':focus-within'));
    if (toolbar.inert !== inert) toolbar.inert = inert;
  };
  const hideHover = () => {
    hoverHideTimer = 0;
    setCarCursor(false);
    hoveringCar = false;
    hoveredVehicle = null;
    collisions.setHoveredVehicle(null);
    setToolbarVisible(false);
  };
  const positionHoverToolbar = () => {
    const toolbar = host.toolbar?.();
    const vehicle = hoveredVehicle ?? (host.hasFocus?.() ? game.focusVehicle : null);
    if (!toolbar || !vehicle) return;
    const painted = host.paintedCar(vehicle.sim);
    if (!painted) return;
    const bounds = maskDocumentBounds(painted.mask.alpha, painted.shape);
    const topRight = renderer.viewportFromDocument(v(bounds.x + bounds.width, bounds.y));
    const carRight = topRight.x;
    const carTop = topRight.y;
    const width = toolbar.getBoundingClientRect().width;
    const height = toolbar.getBoundingClientRect().height;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, carRight + 8));
    const top = Math.max(8, Math.min(window.innerHeight - height - 8, carTop - 8));
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${top}px`;
  };
  const setHover = (event: PointerEvent) => {
    hoverPointer = v(event.clientX, event.clientY);
    const toolbar = host.toolbar?.();
    if (
      manual?.moved ||
      host.options().paused ||
      renderer.vehicleMarkerAt(v(event.clientX, event.clientY)) ||
      document.querySelector('[data-jr-popover-host]')
    ) {
      if (hoverHideTimer) window.clearTimeout(hoverHideTimer);
      hideHover();
      return;
    }
    const onToolbar = !!toolbar && event.composedPath().includes(toolbar);
    const toolbarBounds = toolbar?.getBoundingClientRect();
    const nearToolbar =
      hoveringCar &&
      !!host.options().showToolbar &&
      !!toolbarBounds &&
      event.clientX >= toolbarBounds.left - 20 &&
      event.clientX <= toolbarBounds.right + 20 &&
      event.clientY >= toolbarBounds.top - 20 &&
      event.clientY <= toolbarBounds.bottom + 20;
    const painted = !onToolbar && paintedHit(event);
    const hovered = !!painted || onToolbar || nearToolbar;
    setCarCursor(!!painted);
    if (!hovered && hoveringCar) {
      if (!hoverHideTimer) hoverHideTimer = window.setTimeout(hideHover, 180);
      return;
    }
    if (hoverHideTimer) {
      window.clearTimeout(hoverHideTimer);
      hoverHideTimer = 0;
    }
    if (hovered && !hoveringCar) hoveringCar = true;
    setToolbarVisible(hovered && !!host.options().showToolbar);
    if (!hovered || onToolbar || (nearToolbar && !painted)) return;
    hoveredVehicle = game.focusVehicle ?? null;
    collisions.setHoveredVehicle(hoveredVehicle?.id ?? null);
    positionHoverToolbar();
  };
  const pointerPosition = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return v(event.clientX - rect.left, event.clientY - rect.top);
  };
  const pointerDown = (event: PointerEvent) => {
    canvas.focus();
    if (event.button !== 0 || sim.mode !== 'brick' || drag) return;
    const start = pointerPosition(event);
    const local = sim.body.local(renderer.world(start));
    if (Math.abs(local.x) > 2 || Math.abs(local.y) > 1) return;
    host.activity?.();
    drag = { pointerId: event.pointerId, local, start, current: start };
    canvas.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    host.activity?.();
    drag.current = pointerPosition(event);
    const delta = minus(drag.current, drag.start);
    const size = magnitude(delta);
    const limited = size > 250 ? times(delta, 250 / size) : delta;
    sim.brickForce = { local: drag.local, force: times(v(limited.x, -limited.y), 65) };
  };
  const pointerUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = null;
    sim.brickForce = null;
  };
  const manualPointerDown = (event: PointerEvent) => {
    if (
      !host.options().overlay ||
      !host.options().showVehicle ||
      sim.mode !== 'car' ||
      manual ||
      !event.isPrimary ||
      event.button !== 0 ||
      document.querySelector('[data-jr-popover-host]')
    )
      return;
    const marker = renderer.vehicleMarkerAt(v(event.clientX, event.clientY));
    if (
      !marker &&
      (host.options().paused ||
        !host.options().canPlaceManually ||
        (event.target instanceof Element &&
          event.target.closest('[data-jr-ui],[data-jr-touch-controls]')) ||
        !paintedHit(event))
    )
      return;
    event.preventDefault();
    if (marker) canvas.focus({ preventScroll: true });
    const point = pointerDocument(event);
    const center = renderer.documentPoint(sim.body.position);
    const offset = minus(point, center);
    const pointerAngle = Math.atan2(-offset.y, offset.x);
    manual = {
      pointerId: event.pointerId,
      target: event.target instanceof Element ? event.target : null,
      startClient: v(event.clientX, event.clientY),
      grabOffset: marker ? v() : minus(center, point),
      startAngle: sim.body.angle,
      pointerAngle,
      polarRotation: magnitude(offset) > 20,
      mode: !marker && event.shiftKey && magnitude(sim.body.velocity) < 0.45 ? 'rotate' : 'move',
      moved: false,
      touch: event.pointerType === 'touch',
      marker: marker ?? undefined,
      lastTime: event.timeStamp,
    };
  };
  const manualPointerMove = (event: PointerEvent) => {
    if (!manual || event.pointerId !== manual.pointerId) return;
    const displacement = minus(v(event.clientX, event.clientY), manual.startClient);
    if (!manual.moved && magnitude(displacement) < 5) return;
    if (
      manual.marker &&
      (manual.marker.sim !== sim || !host.options().canPlaceManually || host.options().paused)
    )
      return;
    if (!manual.moved) {
      manual.moved = true;
      host.beginPlacement();
      if (manual.marker || manual.touch) renderer.interruptFollow();
      else renderer.resumeFollow();
      previousCursor = carCursorOwned ? hoverCursorBefore : document.documentElement.style.cursor;
      setCarCursor(false);
      document.documentElement.style.cursor = 'grabbing';
      setToolbarVisible(false);
      if (manual.marker) {
        // Fetch the car to the pointer once; do not sweep collisions/paint across the off-screen gap.
        sim.body.position = renderer.worldFromDocument(pointerDocument(event));
        sim.body.velocity = v();
        sim.body.spin = 0;
      }
      try {
        manual.target?.setPointerCapture(event.pointerId);
      } catch {
        /* The target may have detached. */
      }
    }
    host.activity?.();
    event.preventDefault();
    event.stopImmediatePropagation();
    const dt = Math.max(
      1 / 120,
      Math.min(0.05, (event.timeStamp - manual.lastTime) / 1000 || 1 / 120),
    );
    manual.lastTime = event.timeStamp;
    const pointer = pointerDocument(event);
    const scale = renderer.documentScale();
    if (manual.mode === 'rotate') {
      const center = renderer.documentPoint(sim.body.position);
      const angle = manual.polarRotation
        ? Math.atan2(-(pointer.y - center.y), pointer.x - center.x)
        : 0;
      const delta = manual.polarRotation
        ? Math.atan2(Math.sin(angle - manual.pointerAngle), Math.cos(angle - manual.pointerAngle))
        : displacement.x / 80;
      const previous = sim.body.angle;
      sim.body.angle = manual.startAngle + delta;
      sim.body.spin = Math.max(
        -8,
        Math.min(
          8,
          Math.atan2(Math.sin(sim.body.angle - previous), Math.cos(sim.body.angle - previous)) / dt,
        ),
      );
      collisions.step(sim, renderer, dt, host.options().overlay && sim.barrier);
    } else {
      const current = renderer.documentPoint(sim.body.position);
      const target = plus(pointer, manual.grabOffset);
      const delta = minus(target, current);
      const mask = collisions?.vehicleMask(sim.car.preset);
      const stepPx = Math.max(6, ((mask?.widthM ?? sim.car.preset.geometry.widthM) * scale) / 3);
      const steps = Math.max(1, Math.ceil(magnitude(delta) / stepPx));
      for (let index = 1; index <= steps; index++) {
        const candidate = plus(current, times(delta, index / steps));
        const before = renderer.documentPoint(sim.body.position);
        sim.body.position = renderer.worldFromDocument(candidate);
        const motion = minus(candidate, before);
        const velocity = v(motion.x / scale / (dt / steps), -motion.y / scale / (dt / steps));
        const speed = magnitude(velocity);
        sim.body.velocity = speed > 35 ? times(velocity, 35 / speed) : velocity;
        collisions.step(sim, renderer, dt / steps, host.options().overlay && sim.barrier);
        if (magnitude(minus(renderer.documentPoint(sim.body.position), candidate)) > 2) break;
      }
    }
    sim.body.velocity = v();
    sim.body.spin = 0;
    if (!manual.marker && !manual.touch) renderer.followDocument(sim);
  };
  const manualPointerUp = (event: PointerEvent) => {
    if (!manual || event.pointerId !== manual.pointerId) return;
    if (manual.marker && !manual.moved && event.type !== 'pointercancel') {
      event.preventDefault();
      event.stopImmediatePropagation();
      renderer.revealVehicle(manual.marker.sim);
    }
    if (manual.moved || manual.marker) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = true;
      if (suppressClickTimer) window.clearTimeout(suppressClickTimer);
      suppressClickTimer = window.setTimeout(() => {
        suppressClick = false;
        suppressClickTimer = 0;
      }, 0);
      try {
        manual.target?.releasePointerCapture(event.pointerId);
      } catch {
        /* Already released. */
      }
    }
    clearManual();
  };
  const carClick = (event: MouseEvent) => {
    if (suppressClick) {
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.target instanceof Element && event.target.closest('[data-jr-ui]')) return;
    if (!host.options().onCarClick) return;
    const painted = paintedHit(event);
    if (!painted) return;
    event.preventDefault();
    event.stopPropagation();
    host.carClicked(maskDocumentBounds(painted.mask.alpha, painted.shape));
  };
  const manualScroll = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('[data-jr-touch-controls]')) return;
    renderer.interruptFollow();
  };

  return {
    hitsVehicle: (event: { clientX: number; clientY: number }) =>
      !!paintedHit(event) || !!renderer.vehicleMarkerAt(v(event.clientX, event.clientY)),
    get moved() {
      return !!manual?.moved;
    },
    clear() {
      clearManual();
      sim.brickForce = null;
      drag = null;
    },
    dragArrow() {
      const anchor = drag ? sim.body.world(drag.local) : null;
      return drag && anchor
        ? {
            from: anchor,
            to: plus(anchor, minus(renderer.world(drag.current), renderer.world(drag.start))),
          }
        : null;
    },
    present() {
      setToolbarVisible(hoveringCar);
      if (host.hasFocus?.() && !hoveringCar && host.options().showToolbar && !host.options().paused)
        positionHoverToolbar();
      if (!manual?.moved && hoverPointer && !host.options().paused) {
        const marker = renderer.vehicleMarkerAt(hoverPointer);
        if (marker && !hoveringCar) {
          if (!markerHover) {
            markerCursor = document.documentElement.style.cursor;
            markerHover = true;
          }
          document.documentElement.style.cursor =
            marker.sim === sim && host.options().canPlaceManually ? 'grab' : 'pointer';
        } else if (markerHover) {
          document.documentElement.style.cursor = markerCursor;
          markerHover = false;
        }
      }
      if (hoveredVehicle && game.getVehicle(hoveredVehicle.id) !== hoveredVehicle) {
        hideHover();
        return;
      }
      if (
        hoveringCar &&
        (host.options().paused || document.querySelector('[data-jr-popover-host]'))
      ) {
        if (hoverHideTimer) window.clearTimeout(hoverHideTimer);
        hideHover();
      } else if (hoveringCar) {
        positionHoverToolbar();
        const toolbar = host.toolbar?.();
        const painted = hoveredVehicle ? host.paintedCar(hoveredVehicle.sim) : null;
        const pointer = hoverPointer;
        const documentPointer = pointer
          ? pointerDocument({ clientX: pointer.x, clientY: pointer.y })
          : null;
        const onCar =
          !!painted &&
          !!documentPointer &&
          maskOverlapsRect(painted.mask.alpha, painted.shape, {
            x: documentPointer.x - 2,
            y: documentPointer.y - 2,
            width: 4,
            height: 4,
          });
        setCarCursor(onCar && !manual?.moved);
        const bounds = toolbar?.getBoundingClientRect();
        const onToolbar =
          !!pointer &&
          !!bounds &&
          pointer.x >= bounds.left &&
          pointer.x <= bounds.right &&
          pointer.y >= bounds.top &&
          pointer.y <= bounds.bottom;
        if (!onCar && !onToolbar) {
          if (!hoverHideTimer) hoverHideTimer = window.setTimeout(hideHover, 180);
        } else if (hoverHideTimer) {
          window.clearTimeout(hoverHideTimer);
          hoverHideTimer = 0;
        }
      }
    },
    listen(resources: BrowserResources) {
      resources.listen(window, 'pointerdown', manualPointerDown, true);
      resources.listen(window, 'pointermove', manualPointerMove, { capture: true, passive: false });
      resources.listen(window, 'pointermove', setHover, true);
      resources.listen(window, 'pointerup', manualPointerUp, true);
      resources.listen(window, 'pointercancel', manualPointerUp, true);
      resources.listen(window, 'click', carClick, true);
      resources.listen(window, 'wheel', manualScroll, { passive: true });
      resources.listen(
        window,
        'touchmove',
        (event: TouchEvent) => {
          if (manual && event.touches.length === 1) event.preventDefault();
          else manualScroll(event);
        },
        { capture: true, passive: false },
      );
      resources.listen(canvas, 'pointerdown', pointerDown);
      resources.listen(canvas, 'pointermove', pointerMove);
      resources.listen(canvas, 'pointerup', pointerUp);
      resources.listen(canvas, 'pointercancel', pointerUp);
    },
    dispose() {
      clearManual();
      sim.brickForce = null;
      drag = null;
      if (hoverHideTimer) window.clearTimeout(hoverHideTimer);
      if (suppressClickTimer) window.clearTimeout(suppressClickTimer);
      hideHover();
      if (markerHover) document.documentElement.style.cursor = markerCursor;
    },
  };
}
