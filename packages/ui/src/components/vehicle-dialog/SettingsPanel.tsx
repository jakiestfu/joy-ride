import { normalizeVehicleLighting } from '@joy-ride/engine/rendering';
import { coreOptionEntries, type DriveSettings } from '@joy-ride/engine/playground';
import { OptionControl } from '../settings/OptionControl';

export function SettingsPanel({
  options,
  onChange,
  portalRoot,
}: {
  options: DriveSettings;
  onChange: (patch: Partial<DriveSettings>) => void;
  portalRoot: ShadowRoot;
}) {
  const entries = coreOptionEntries.filter(
    (entry) => entry.category === 'game' && entry.visitor !== false,
  );
  if (!options.showGameSettings) return null;
  return (
    <section aria-label="Game settings" className="min-h-full space-y-1 px-5 py-3 text-xs">
      <p className="mb-3 text-muted-foreground">
        Adjust visuals, sound, performance, and playground rules.
      </p>
      {entries.map((entry) => {
        const current =
          entry.storage === 'lighting'
            ? normalizeVehicleLighting(options.lighting)[
                entry.key as keyof NonNullable<DriveSettings['lighting']>
              ]
            : options[entry.key as keyof DriveSettings];
        const change = (value: unknown) =>
          onChange(
            entry.storage === 'lighting'
              ? { lighting: { ...normalizeVehicleLighting(options.lighting), [entry.key]: value } }
              : { [entry.key]: value },
          );
        const id = `settings-${entry.key}`;
        return (
          <div
            key={entry.key}
            className="flex items-center justify-between gap-5 border-b border-border/60 py-3 last:border-0"
          >
            <label htmlFor={id} className="grid min-w-0 gap-1 font-medium">
              <span>{entry.label}</span>
              {entry.help && (
                <span className="max-w-60 font-normal text-muted-foreground">{entry.help}</span>
              )}
            </label>
            <OptionControl
              entry={entry}
              value={current}
              onChange={change}
              id={id}
              container={portalRoot}
            />
          </div>
        );
      })}
    </section>
  );
}
