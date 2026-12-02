import { useLayoutEffect, useRef, useState } from 'react';
import { CaretLeftIcon, CaretRightIcon, SquaresFourIcon, CheckIcon } from '@phosphor-icons/react';
import {
  vehicleCategories,
  vehicleStats,
  type VehicleToolDefinition,
} from '@joy-ride/engine/vehicles';
import { Button } from '../ui/button';
import { Progress, ProgressLabel, ProgressValue } from '../ui/progress';
import { VehiclePreview } from '../vehicle-preview/VehiclePreview';
import type { VehiclePopoverProps } from './types';

export function VehiclePanel({
  preset,
  presets,
  tools,
  options,
  showVehicleNames,
  onSelectPreset,
}: Pick<VehiclePopoverProps, 'preset' | 'presets' | 'options' | 'onSelectPreset'> & {
  tools: readonly VehicleToolDefinition[];
  showVehicleNames: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const selectedCard = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!showAll || !selectedCard.current) return;
    const scroller = selectedCard.current.closest<HTMLElement>('.joy-pause-panels');
    if (!scroller) return;
    const card = selectedCard.current.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    scroller.scrollTop += card.top + card.height / 2 - (viewport.top + viewport.height / 2);
  }, [showAll, preset.id]);
  const selectedIndex = Math.max(
    0,
    presets.findIndex((item) => item.id === preset.id),
  );
  const selectIndex = (index: number) => {
    const next = presets[Math.max(0, Math.min(presets.length - 1, index))];
    if (next) onSelectPreset(next);
  };
  return (
    <section className="joy-pause-vehicle-panel min-h-full text-sm">
      <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-2.5">
        <Button
          variant="outline"
          size="sm"
          onClick={() => selectIndex(selectedIndex - 1)}
          disabled={selectedIndex === 0}
          aria-label="Previous vehicle"
        >
          <CaretLeftIcon /> <span className="hidden min-[601px]:inline">Previous</span>
        </Button>
        <div className="min-w-0 text-center">
          <span className="block whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Vehicle {selectedIndex + 1} of {presets.length}
          </span>
          {showVehicleNames && <strong className="block truncate text-sm">{preset.name}</strong>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={showAll ? 'Back to vehicle' : 'View all vehicles'}
            title={showAll ? 'Back to vehicle' : 'View all vehicles'}
            aria-pressed={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            <SquaresFourIcon />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => selectIndex(selectedIndex + 1)}
            disabled={selectedIndex === presets.length - 1}
            aria-label="Next vehicle"
          >
            Next <CaretRightIcon />
          </Button>
        </div>
      </div>
      {showAll ? (
        <div aria-label="All vehicles" className="space-y-5">
          {vehicleCategories.map((category) => {
            const group = presets.filter(
              (vehicle) => (vehicle.category ?? 'Sports cars') === category,
            );
            if (!group.length) return null;
            return (
              <section key={category} aria-label={category}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {category} <span className="font-normal">({group.length})</span>
                </h3>
                <div className="grid grid-cols-2 gap-3 min-[601px]:grid-cols-4">
                  {group.map((vehicle) => {
                    const selected = vehicle.id === preset.id;
                    return (
                      <button
                        key={vehicle.id}
                        ref={selected ? selectedCard : undefined}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`Select ${showVehicleNames ? vehicle.name : `vehicle ${presets.indexOf(vehicle) + 1}`}`}
                        onClick={() => {
                          onSelectPreset(vehicle);
                          setShowAll(false);
                        }}
                        className={`relative flex min-w-0 flex-col items-center rounded-xl border p-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${selected ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-border bg-muted/20 hover:bg-muted/60'}`}
                      >
                        {selected && (
                          <CheckIcon
                            aria-label="Selected"
                            className="absolute top-2 right-2 size-4 text-primary"
                          />
                        )}
                        <div className="flex h-36 w-full items-center justify-center overflow-hidden">
                          {vehicle.image ? (
                            <img
                              src={vehicle.image.src}
                              alt=""
                              className="w-32 max-w-none rotate-90 object-contain"
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Vehicle {presets.indexOf(vehicle) + 1}
                            </span>
                          )}
                        </div>
                        {showVehicleNames && (
                          <span className="min-h-8 w-full text-center text-[11px] leading-4">
                            {vehicle.name}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <VehiclePreview
            preset={preset}
            availableTools={tools.map((tool) => tool.id)}
            masterVolume={options.masterVolume}
            showVehicleNames={showVehicleNames}
          />
          <div className="joy-pause-vehicle-stats">
            {vehicleStats(preset, presets).map((stat) => (
              <Progress key={stat.label} value={stat.value} className="gap-1.5">
                <ProgressLabel className="text-xs text-muted-foreground">
                  {stat.label}
                </ProgressLabel>
                <ProgressValue className="text-xs" />
              </Progress>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
