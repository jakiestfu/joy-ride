import type { BrowserPresentation, BrowserSession } from '@joy-ride/browser';
import { invokeHost } from '@joy-ride/engine/engine';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { InfoIcon, SpeakerHighIcon, SpeakerSlashIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { JoyRideProps } from './JoyRide';
import { Toolbar, ToolbarButton } from '../overlays/Toolbar';
import { shadowCss } from '../ui/shadow-css';
import rawThemeCss from '../ui/theme.css?inline';

const themeCss = shadowCss(rawThemeCss);

/** Isolated toolbar and touch-control camera clearance for the browser session. */
export function useBrowserPresentation(
  props: JoyRideProps,
  session: RefObject<BrowserSession | null>,
) {
  const current = useRef(props);
  current.current = props;
  const toolbarElement = useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const hasExit = !!props.onExit;
  const hasToolbar = !!props.overlay && (hasExit || !!props.onToggleMute || !!props.onControlsHelp);
  useEffect(() => {
    if (!hasToolbar) return;
    const host = document.createElement('joy-ride-vehicle-toolbar');
    host.dataset.jrUi = '';
    if (props.focusScope) host.dataset.jrFocusScope = props.focusScope;
    host.style.cssText = `position:fixed;left:0;top:0;z-index:${overlayZIndex('controls')};pointer-events:none`;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = themeCss;
    root.append(style);
    document.body.append(host);
    setShadow(root);
    return () => {
      host.remove();
      setShadow(null);
    };
  }, [hasToolbar, props.focusScope]);
  const call = (callback: (() => void) | undefined) =>
    invokeHost((error) => {
      const registry = session.current?.handle.getPlayground()?.registry;
      if (registry) registry.report(error);
      else console.error('JoyRide host callback failed', error);
    }, callback);
  const adapter = useMemo<BrowserPresentation>(
    () => ({
      toolbar: () => toolbarElement.current,
      cameraFrame() {
        const touch = Array.from(document.querySelectorAll('[data-jr-touch-controls] > div'));
        const bottom = touch.length
          ? Math.min(...touch.map((element) => element.getBoundingClientRect().top)) - 16
          : window.innerHeight;
        return touch.length
          ? { x: 0, y: 0, width: window.innerWidth, height: Math.max(160, bottom) }
          : null;
      },
    }),
    [],
  );
  const toolbar =
    props.overlay && shadow && (hasExit || props.onToggleMute || props.onControlsHelp)
      ? createPortal(
          <Toolbar
            ref={toolbarElement}
            data-jr-ui=""
            aria-label="Vehicle controls"
            visible={false}
            inert
            className="fixed pointer-events-auto"
            style={{ zIndex: overlayZIndex('controls') }}
          >
            {props.onToggleMute && (
              <ToolbarButton
                iconOnly
                aria-label={(props.masterVolume ?? 1) > 0 ? 'Mute audio' : 'Unmute audio'}
                onClick={() => call(current.current.onToggleMute)}
              >
                {(props.masterVolume ?? 1) > 0 ? (
                  <SpeakerHighIcon size={14} />
                ) : (
                  <SpeakerSlashIcon size={14} />
                )}
              </ToolbarButton>
            )}
            {props.onControlsHelp && (
              <ToolbarButton
                iconOnly
                aria-label="Open controls help"
                title="Controls help"
                onClick={() => call(current.current.onControlsHelp)}
              >
                <InfoIcon size={14} />
              </ToolbarButton>
            )}
            {hasExit && (
              <ToolbarButton
                iconOnly
                aria-label="Quit simulation"
                onClick={() => call(current.current.onExit)}
              >
                <XIcon size={14} />
              </ToolbarButton>
            )}
          </Toolbar>,
          shadow,
        )
      : null;
  return { adapter, toolbar };
}
