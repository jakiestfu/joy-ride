import { visitorSettingsPatch } from '@joy-ride/engine/playground';
import {
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type CSSProperties,
  type HTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { resolveCoreOptions, dialogTabs, type DriveSettings } from '@joy-ride/engine/playground';
import { availableVehicleTools, numberedVehicleSlots } from '@joy-ride/engine/vehicles';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import {
  SpeakerHighIcon,
  SpeakerSlashIcon,
  XIcon,
  CarProfileIcon,
  CubeIcon,
  CrosshairIcon,
  GearIcon,
  KeyboardIcon,
  CodeIcon,
  BookOpenTextIcon,
} from '@phosphor-icons/react';
import { Button } from '../ui/button';
import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
} from '../ui/sidebar';
import { JoyRideLogo } from '../brand/JoyRideLogo';
import { GitHubButton } from './GitHubButton';
import { shadowCss } from '../ui/shadow-css';
import rawThemeCss from '../ui/theme.css?inline';
import pauseMenuCss from './VehiclePopover.css?inline';
import documentationCss from '../documentation/Documentation.css?inline';
import packageManifest from '../../../package.json';
import type { DocumentationLocation } from '../../documentation/document';
import type { VehiclePopoverTab, VehiclePopoverProps } from './types';
import { useDialogSurface } from './useDialogSurface';
import { VehiclePanel } from './VehiclePanel';
import { SettingsPanel } from './SettingsPanel';
import { ControlsPanel } from './ControlsPanel';
import { ToolsPanel } from './ToolsPanel';
import { ObjectsPanel } from './ObjectsPanel';
const themeCss = shadowCss(rawThemeCss);
const dialogStyles = `${themeCss}\n${pauseMenuCss}\n${documentationCss}`;
const Documentation = lazy(() =>
  import('../documentation/Documentation').then((module) => ({ default: module.Documentation })),
);
const EmbedPanel = lazy(() =>
  import('./EmbedPanel').then((module) => ({ default: module.EmbedPanel })),
);

export type { VehiclePopoverTab, VehiclePopoverProps } from './types';
function accentForeground(color: string): string {
  const channels = [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16) / 255);
  const luminance = channels.reduce((total, channel, index) => {
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return total + linear * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  return luminance > 0.179 ? '#111111' : '#ffffff';
}
function PauseMenuFrame({ children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props}>{children}</div>;
}

const navigation = {
  vehicle: { title: 'Vehicle', icon: CarProfileIcon },
  objects: { title: 'Objects', icon: CubeIcon },
  weapons: { title: 'Tools', icon: CrosshairIcon },
  settings: { title: 'Settings', icon: GearIcon },
  controls: { title: 'Controls', icon: KeyboardIcon },
  embed: { title: 'Install', icon: CodeIcon },
  documentation: { title: 'Documentation', icon: BookOpenTextIcon },
} as const;

function SpeakerIcon({ muted }: { muted: boolean }) {
  return muted ? <SpeakerSlashIcon aria-hidden="true" /> : <SpeakerHighIcon aria-hidden="true" />;
}

export function VehiclePopover(props: VehiclePopoverProps) {
  return (
    <VehiclePopoverContent
      {...props}
      appearance={resolveCoreOptions({ ...props.options, ...props })}
    />
  );
}

function VehiclePopoverContent({
  appearance,
  dialogTheme,
  focusScope,
  frame,
  preset,
  slots,
  presets,
  options,
  onSelectPreset,
  onChange,
  onClose,
  onQuit,
  onReset,
  initialTab = 'vehicle',
  embed,
  objects,
  onDriveToObject,
}: VehiclePopoverProps & { appearance: DriveSettings }) {
  const Frame = frame ?? PauseMenuFrame;
  const [selectedTab, setActiveTab] = useState<VehiclePopoverTab>(initialTab);
  const [documentationLocation, setDocumentationLocation] = useState<DocumentationLocation>({
    chapter: '',
    anchor: '',
  });
  const [documentationSearchTarget, setDocumentationSearchTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [logoHovered, setLogoHovered] = useState(false);
  const lastVolume = useRef(options.masterVolume || 1);
  const toolsEnabled = appearance.toolsEnabled && options.toolsEnabled;
  const tools = availableVehicleTools(slots, toolsEnabled);
  const actionableTools = tools.filter((tool) => tool.id !== 'boost' && tool.keys.length > 0);
  const assignments = numberedVehicleSlots(slots, { toolsEnabled });
  const showGameSettings = appearance.showGameSettings && options.showGameSettings;
  const changeOptions = (patch: Partial<typeof options>) =>
    onChange(visitorSettingsPatch({ ...options, showGameSettings }, patch));
  const tabs = dialogTabs.filter(
    (tab) =>
      appearance.vehicleTabs.includes(tab) &&
      (tab !== 'settings' || showGameSettings) &&
      (tab !== 'weapons' || actionableTools.length > 0) &&
      (tab !== 'embed' || !!embed),
  );
  // A host may hide tabs while the dialog is open or request a hidden initial tab.
  const activeTab = tabs.includes(selectedTab) ? selectedTab : (tabs[0] ?? 'vehicle');
  const { portalRoot, dialogRef, placement, dragging, headerProps } = useDialogSurface({
    styles: dialogStyles,
    focusScope,
    theme: dialogTheme,
    size:
      activeTab === 'documentation' ? { width: 1040, height: 720 } : { width: 760, height: 650 },
    onEscape: onClose,
    onReset,
    shortcutsEnabled: activeTab !== 'documentation',
  });
  const volumePercent = Math.round(options.masterVolume * 100);
  const title = appearance.showVehicleNames ? preset.name : 'Vehicle';

  useEffect(() => {
    if (options.masterVolume > 0) lastVolume.current = options.masterVolume;
  }, [options.masterVolume]);
  useEffect(() => setActiveTab(initialTab), [initialTab]);

  const style = {
    ...placement,
    pointerEvents: 'auto',
    ...(appearance.accentColor
      ? {
          '--joy-ride-accent-color': appearance.accentColor,
          '--joy-ride-accent-foreground': accentForeground(appearance.accentColor),
        }
      : {}),
    ...(options.dialogFontFamily
      ? {
          '--jr-dialog-font-family':
            options.dialogFontFamily === 'inherit'
              ? getComputedStyle(document.body).fontFamily
              : options.dialogFontFamily,
        }
      : {}),
  } as CSSProperties;
  const toggleMute = () =>
    changeOptions({ masterVolume: options.masterVolume > 0 ? 0 : lastVolume.current });
  if (!portalRoot) return null;
  return (
    <>
      {createPortal(
        <div
          data-jr-ui=""
          aria-hidden="true"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: overlayZIndex('dialogBackdrop'),
            pointerEvents: 'auto',
            background: 'rgba(0, 0, 0, 0.4)',
          }}
        />,
        document.body,
      )}
      {createPortal(
        <>
          <div
            ref={dialogRef}
            data-jr-ui=""
            className="joy-pause-menu"
            data-documentation={activeTab === 'documentation' || undefined}
            role="dialog"
            aria-label={`Joy Ride pause menu — ${title}`}
            aria-modal="true"
            tabIndex={-1}
            style={style}
            onPointerEnter={() => setLogoHovered(true)}
            onPointerLeave={() => setLogoHovered(false)}
          >
            <Frame className="joy-pause-frame rounded-xl">
              <div className="joy-pause-layout flex w-full">
                <Sidebar className="joy-pause-sidebar">
                  {appearance.showLogo && (
                    <SidebarHeader className="joy-pause-brand">
                      <div className="joy-pause-logo-backing">
                        <JoyRideLogo className="joy-pause-logo" hovered={logoHovered} />
                      </div>
                    </SidebarHeader>
                  )}
                  <SidebarContent>
                    <SidebarGroup>
                      <nav aria-label="Vehicle configuration">
                        <SidebarMenu>
                          {tabs.map((tab) => {
                            const Icon = navigation[tab].icon;
                            return (
                              <SidebarMenuItem key={tab}>
                                <SidebarMenuButton
                                  isActive={activeTab === tab}
                                  aria-current={activeTab === tab ? 'page' : undefined}
                                  title={navigation[tab].title}
                                  onClick={() => {
                                    setActiveTab(tab);
                                  }}
                                >
                                  <Icon aria-hidden="true" />
                                  <span>{navigation[tab].title}</span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </SidebarMenu>
                      </nav>
                    </SidebarGroup>
                  </SidebarContent>
                  <div
                    className={`joy-pause-version px-4 py-2 font-mono text-[9px] text-muted-foreground ${appearance.showGithub ? 'border-b border-sidebar-border' : ''}`}
                  >
                    v{packageManifest.version}
                  </div>
                  {appearance.showGithub && (
                    <SidebarFooter className="joy-pause-sidebar-footer">
                      <GitHubButton />
                    </SidebarFooter>
                  )}
                </Sidebar>
                <div className="joy-pause-workspace">
                  <header
                    className="joy-pause-header"
                    data-unbranded={!appearance.showLogo ? '' : undefined}
                    data-documentation={activeTab === 'documentation' || undefined}
                    role="group"
                    tabIndex={0}
                    aria-label="Move pause menu. Drag or use arrow keys; Home centers it."
                    data-dragging={dragging || undefined}
                    {...headerProps}
                  >
                    <div className="joy-pause-heading">
                      <h1>{navigation[activeTab].title}</h1>
                    </div>
                    <div className="joy-pause-header-actions">
                      {activeTab === 'documentation' && (
                        <div
                          ref={setDocumentationSearchTarget}
                          className="joy-pause-documentation-search"
                        />
                      )}
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={toggleMute}
                        aria-label={options.masterVolume ? 'Mute audio' : 'Unmute audio'}
                        title={`${options.masterVolume ? 'Mute' : 'Unmute'} audio (${volumePercent}%)`}
                      >
                        <SpeakerIcon muted={!options.masterVolume} />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={onClose}
                        aria-label="Close vehicle settings"
                      >
                        <XIcon />
                      </Button>
                    </div>
                  </header>
                  <div className="joy-pause-content">
                    <div className="joy-pause-body min-h-0 flex-1">
                      <div
                        className="joy-pause-panels min-h-0 flex-1 overflow-auto"
                        data-documentation={activeTab === 'documentation' || undefined}
                      >
                        {activeTab === 'documentation' && (
                          <Suspense
                            fallback={
                              <p role="status" className="p-5 text-muted-foreground">
                                Loading API reference…
                              </p>
                            }
                          >
                            <Documentation
                              location={documentationLocation}
                              onNavigate={setDocumentationLocation}
                              searchTarget={documentationSearchTarget}
                            />
                          </Suspense>
                        )}
                        {activeTab === 'vehicle' && (
                          <VehiclePanel
                            preset={preset}
                            presets={presets}
                            options={options}
                            tools={tools}
                            showVehicleNames={appearance.showVehicleNames}
                            onSelectPreset={onSelectPreset}
                          />
                        )}
                        {activeTab === 'objects' && (
                          <ObjectsPanel
                            objects={objects}
                            onReveal={onClose}
                            onDriveTo={onDriveToObject}
                            onReset={onReset}
                          />
                        )}
                        {activeTab === 'settings' && showGameSettings && (
                          <SettingsPanel
                            options={options}
                            onChange={changeOptions}
                            portalRoot={portalRoot}
                          />
                        )}
                        {activeTab === 'controls' && (
                          <ControlsPanel tools={tools} assignments={assignments} />
                        )}
                        {activeTab === 'weapons' && <ToolsPanel tools={actionableTools} />}
                        {embed && activeTab === 'embed' && (
                          <Suspense
                            fallback={
                              <p role="status" className="p-5 text-muted-foreground">
                                Loading installation options…
                              </p>
                            }
                          >
                            <EmbedPanel embed={embed} />
                          </Suspense>
                        )}
                      </div>
                    </div>
                    <footer className="joy-pause-footer">
                      <div className="joy-pause-footer-actions">
                        <Button type="button" variant="outline" onClick={onQuit}>
                          Quit
                        </Button>
                        <Button type="button" className="joy-pause-close-button" onClick={onClose}>
                          Close
                        </Button>
                      </div>
                    </footer>
                  </div>
                </div>
              </div>
            </Frame>
          </div>
        </>,
        portalRoot,
      )}
    </>
  );
}
