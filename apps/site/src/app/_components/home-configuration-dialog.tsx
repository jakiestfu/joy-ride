'use client';

import { VehiclePopover } from '@joy-ride/ui/vehicle-popover';
import type { VehiclePopoverProps } from '@joy-ride/ui';
import {
  asyncEmbedCode,
  bookmarkletUrl,
  fullEmbedCode,
  npmEmbedCode,
  reactEmbedCode,
} from '@joy-ride/embed/bookmarklet';

type EmbedOptions = NonNullable<NonNullable<VehiclePopoverProps['embed']>['configuration']>;

export function HomeConfigurationDialog({
  configuration,
  embedOptions,
  onConfigure,
  ...props
}: Omit<VehiclePopoverProps, 'embed'> & {
  configuration: Parameters<typeof fullEmbedCode>[0];
  embedOptions: EmbedOptions;
  onConfigure: (options: EmbedOptions) => void;
}) {
  return (
    <VehiclePopover
      {...props}
      embed={{
        bookmarklet: bookmarkletUrl(configuration),
        html: fullEmbedCode(configuration),
        async: asyncEmbedCode(configuration),
        npm: npmEmbedCode(configuration),
        react: reactEmbedCode(configuration),
        configuration: embedOptions,
        onConfigure,
      }}
    />
  );
}
