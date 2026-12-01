import type { CarAnchor } from '@joy-ride/browser';
import {
  createPlaygroundConfiguration,
  runtimeOptions,
  updateRuntimeOptions,
  type DriveSettings,
  type PlaygroundConfiguration,
  type RuntimeOptionsPatch,
} from '@joy-ride/engine/playground';
import type { VehiclePreset } from '@joy-ride/engine/vehicles';
import type { VehiclePopoverTab } from '@joy-ride/ui';
import {
  asyncEmbedCode,
  bookmarkletUrl,
  fullEmbedCode,
  npmEmbedCode,
  reactEmbedCode,
} from '../startup/bookmarklet';
import type { MountOptions } from '../contracts';

type EmbedPresentationInput = {
  options: MountOptions;
  settings: DriveSettings;
  preset: VehiclePreset;
  popoverAnchor: CarAnchor | null;
  popoverTab: VehiclePopoverTab;
  embedSettings?: RuntimeOptionsPatch;
  requestedMasterVolume: number;
  exportConfiguration?: () => PlaygroundConfiguration;
};

export function embedPresentationSnapshot(input: EmbedPresentationInput) {
  const {
    settings,
    preset,
    popoverAnchor,
    popoverTab,
    embedSettings,
    requestedMasterVolume,
    exportConfiguration,
  } = input;
  const embedConfiguration =
    embedSettings ?? runtimeOptions({ ...settings, masterVolume: requestedMasterVolume });
  let configuration: PlaygroundConfiguration | undefined;
  let exportError: string | undefined;
  if (popoverAnchor && exportConfiguration) {
    try {
      configuration = exportConfiguration();
      if (embedSettings) {
        const { format: _format, version: _version, ...base } = configuration;
        configuration = createPlaygroundConfiguration({
          ...base,
          ...runtimeOptions(
            updateRuntimeOptions(
              { ...settings, masterVolume: requestedMasterVolume },
              embedSettings,
            ),
          ),
        });
      }
    } catch (error) {
      exportError = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    settings,
    preset,
    popover: { anchor: popoverAnchor, tab: popoverTab },
    exportedConfiguration: configuration,
    embed: {
      bookmarklet: popoverAnchor && configuration ? bookmarkletUrl(configuration) : '',
      html: popoverAnchor && configuration ? fullEmbedCode(configuration) : '',
      async: popoverAnchor && configuration ? asyncEmbedCode(configuration) : '',
      npm: popoverAnchor && configuration ? npmEmbedCode(configuration) : '',
      react: popoverAnchor && configuration ? reactEmbedCode(configuration) : '',
      error: exportError,
      configuration: embedConfiguration,
    },
  };
}

export type EmbedPresentationSnapshot = ReturnType<typeof embedPresentationSnapshot>;
