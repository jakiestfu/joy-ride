import type { ComponentType, HTMLAttributes } from 'react';
import type { DialogTab, CoreOptionsPatch } from '@joy-ride/engine/playground';

import type { VehiclePreset } from '@joy-ride/engine/vehicles';
import type { VehicleSlots } from '@joy-ride/engine/vehicles';
import type { DriveSettings } from '@joy-ride/engine/playground';
import type { EmbedConfiguration } from '../embed/EmbedSettings';
import type { SceneObjectInspector } from '@joy-ride/browser';
import type { DialogThemeMode } from '../ui/sync-shadow-theme';
export type VehiclePopoverTab = DialogTab;
export type VehiclePopoverProps = CoreOptionsPatch & {
  dialogTheme?: DialogThemeMode;
  focusScope?: string;
  /** Optional surface wrapper, retaining the actual dialog content and behavior. */
  frame?: ComponentType<HTMLAttributes<HTMLDivElement>>;
  preset: VehiclePreset;
  slots?: Readonly<VehicleSlots>;
  presets: readonly VehiclePreset[];
  options: DriveSettings;
  onSelectPreset: (preset: VehiclePreset) => void;
  onChange: (changes: Partial<DriveSettings>) => void;
  onClose: () => void;
  onQuit: () => void;
  onReset: () => void;
  initialTab?: VehiclePopoverTab;
  embed?: {
    bookmarklet: string;
    html: string;
    async: string;
    npm: string;
    react?: string;
    error?: string;
    configuration?: EmbedConfiguration;
    onConfigure?: (configuration: EmbedConfiguration) => void;
  };
  objects?: SceneObjectInspector;
  onDriveToObject?: (target: Element) => void;
};
