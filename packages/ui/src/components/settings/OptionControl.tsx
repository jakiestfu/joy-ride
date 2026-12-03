import {
  defaultVehicleHint,
  defaultFocusHint,
  vehicleHintPlacements,
  vehicleHintDismissModes,
  type OptionEntry,
  type VehicleHintOptions,
} from '@joy-ride/engine/playground';
import { Switch } from '../ui/switch';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Slider } from '../ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

const title = (value: string) => value[0]?.toUpperCase() + value.slice(1);
export function OptionControl({
  entry,
  value,
  onChange,
  container,
  id,
}: {
  entry: OptionEntry;
  value: unknown;
  onChange: (value: unknown) => void;
  container?: ShadowRoot;
  id: string;
}) {
  if (entry.control === 'toggle')
    return (
      <Switch
        id={id}
        aria-label={entry.label}
        checked={Boolean(value)}
        onCheckedChange={onChange}
      />
    );
  if (entry.control === 'select')
    return (
      <Select value={String(value)} onValueChange={onChange}>
        <SelectTrigger id={id} aria-label={entry.label} size="sm" className="w-40 text-xs">
          <SelectValue>{title(String(value))}</SelectValue>
        </SelectTrigger>
        <SelectContent container={container}>
          {entry.choices?.map((choice) => (
            <SelectItem key={choice} value={choice}>
              {title(choice)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  if (entry.control === 'number')
    return (
      <div className="flex w-40 items-center gap-3">
        <Slider
          id={id}
          aria-label={entry.label}
          min={entry.min}
          max={entry.max}
          step={entry.step}
          value={[Number(value)]}
          onValueChange={(next) => onChange(Number(Array.isArray(next) ? next[0] : next))}
        />
        <output className="min-w-8 text-right tabular-nums">
          {entry.max === 1 ? `${Math.round(Number(value) * 100)}%` : String(value)}
        </output>
      </div>
    );
  if (entry.control === 'tabs') {
    const chosen = value as readonly string[];
    return (
      <fieldset
        id={id}
        aria-label={entry.label}
        className="grid w-full grid-cols-2 gap-x-4 gap-y-2"
      >
        {entry.choices?.map((choice) => (
          <label key={choice} className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={chosen.includes(choice)}
              onCheckedChange={(checked) =>
                onChange(checked ? [...chosen, choice] : chosen.filter((item) => item !== choice))
              }
            />
            {choice === 'weapons' ? 'Tools' : choice === 'settings' ? 'Settings' : title(choice)}
          </label>
        ))}
      </fieldset>
    );
  }
  if (entry.control === 'hint') {
    const hint = value as boolean | VehicleHintOptions;
    const defaults = entry.key === 'requireFocus' ? defaultFocusHint : defaultVehicleHint;
    const change = (patch: VehicleHintOptions) =>
      onChange({ ...(typeof hint === 'object' ? hint : {}), ...patch });
    return (
      <fieldset id={id} aria-label={entry.label} className="w-full space-y-3">
        <label className="flex items-center gap-2">
          <Switch
            checked={hint !== false}
            onCheckedChange={(checked) =>
              onChange(checked ? (entry.key === 'requireFocus' ? true : {}) : false)
            }
          />
          {entry.key === 'requireFocus' ? 'Require focus to drive' : 'Show after arrival'}
        </label>
        {entry.key === 'requireFocus' && hint !== false && (
          <label className="flex items-center gap-2">
            <Switch
              checked={typeof hint === 'object'}
              onCheckedChange={(checked) => onChange(checked ? {} : true)}
            />
            Show focus hint
          </label>
        )}
        {typeof hint === 'object' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1">
              Text
              <Input
                value={hint.text ?? defaults.text}
                onChange={(e) => change({ text: e.target.value })}
              />
            </label>
            <label className="grid gap-1">
              Delay (ms)
              <Input
                type="number"
                min={0}
                value={hint.showAfter ?? defaults.showAfter}
                onChange={(e) => change({ showAfter: Number(e.target.value) })}
              />
            </label>
            <label className="grid gap-1">
              Placement
              <select
                value={hint.placement ?? defaults.placement}
                onChange={(e) =>
                  change({ placement: e.target.value as VehicleHintOptions['placement'] })
                }
              >
                {vehicleHintPlacements.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {entry.key !== 'requireFocus' && (
              <label className="grid gap-1">
                Dismiss on
                <select
                  value={hint.dismiss ?? defaults.dismiss}
                  onChange={(e) =>
                    change({ dismiss: e.target.value as VehicleHintOptions['dismiss'] })
                  }
                >
                  {vehicleHintDismissModes.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </fieldset>
    );
  }
  if (entry.control === 'color' && entry.default === undefined)
    return (
      <div className="flex w-40 items-center justify-end gap-3">
        <Switch
          id={id}
          aria-label={entry.label}
          checked={typeof value === 'string'}
          onCheckedChange={(enabled) => onChange(enabled ? '#66e6ff' : undefined)}
        />
        {typeof value === 'string' && (
          <Input
            type="color"
            aria-label={`${entry.label} color`}
            className="w-20 p-1"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>
    );
  return (
    <Input
      id={id}
      aria-label={entry.label}
      type={entry.control}
      className={entry.control === 'color' ? 'w-20 p-1' : 'w-40 text-xs'}
      value={String(value ?? (entry.control === 'color' ? '#000000' : ''))}
      onChange={(e) => onChange(e.target.value || undefined)}
    />
  );
}
