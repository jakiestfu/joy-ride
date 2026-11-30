import { useState, useSyncExternalStore } from 'react';
import {
  ArrowCounterClockwiseIcon,
  CarProfileIcon,
  CubeIcon,
  EyeIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import type { SceneObject, SceneObjectInspector } from '@joy-ride/browser';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { NativeSelect, NativeSelectOption } from '../ui/native-select';

const empty: readonly SceneObject[] = Object.freeze([]);
const emptySnapshot = () => empty;
const noSubscription = () => () => {};

export function ObjectsPanel({
  objects,
  onReveal,
  onDriveTo,
  onReset,
}: {
  objects?: SceneObjectInspector;
  onReveal: () => void;
  onDriveTo?: (target: Element) => void;
  onReset: () => void;
}) {
  const all = useSyncExternalStore(
    objects?.subscribe ?? noSubscription,
    objects?.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [message, setMessage] = useState('');
  const kinds = [
    ...new Set([
      ...all.flatMap((object) => object.capabilities),
      ...(filter === 'all' ? [] : [filter]),
    ]),
  ].sort();
  const query = search.trim().toLowerCase();
  const shown = all.filter(
    (object) =>
      (filter === 'all' || object.capabilities.includes(filter)) &&
      [object.name, object.id, object.element, ...object.capabilities]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  const reveal = (object: SceneObject) => {
    if (!objects?.getTarget(object.id)) {
      setMessage('That object is no longer available.');
      return;
    }
    onReveal();
    requestAnimationFrame(() => objects.reveal(object.id));
  };
  const driveTo = (object: SceneObject) => {
    const target = objects?.getTarget(object.id);
    if (target) onDriveTo?.(target);
    else setMessage('That object is no longer available.');
  };
  return (
    <section aria-label="Scene objects" className="min-h-full space-y-4 px-3 py-3 text-xs">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">
            {all.length} active {all.length === 1 ? 'object' : 'objects'}
          </h2>
          <p className="mt-1.5 leading-relaxed text-muted-foreground">
            Show highlights an object on the page. Drive to makes a short skid toward it. Reset
            restores that object; remove leaves the HTML in place.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-[11px]"
          onClick={() => {
            onReset();
            setMessage('Scene reset.');
          }}
        >
          Reset scene
        </Button>
      </div>
      <div className="flex gap-2">
        <Input
          aria-label="Search scene objects"
          placeholder="Find an object…"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setMessage('');
          }}
          className="h-8 min-w-0 flex-1 text-xs"
        />
        <NativeSelect
          aria-label="Object type"
          size="sm"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setMessage('');
          }}
        >
          <NativeSelectOption value="all">All types</NativeSelectOption>
          {kinds.map((kind) => (
            <NativeSelectOption key={kind} value={kind}>
              {kind}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <p role="status" aria-live="polite" className="min-h-4 text-[10px] text-muted-foreground">
        {message ||
          (search || filter !== 'all'
            ? `${shown.length} of ${all.length} objects`
            : 'Live objects from this simulation')}
      </p>
      {!shown.length ? (
        <div className="rounded-lg border border-dashed p-8 text-center leading-relaxed text-muted-foreground">
          <CubeIcon size={24} className="mx-auto mb-3 opacity-50" />
          {all.length
            ? 'No objects match those filters.'
            : objects
              ? 'No active objects in this scene yet.'
              : 'Start a playground to inspect its objects here.'}
        </div>
      ) : (
        <ul aria-label="Active scene objects" className="divide-y divide-border">
          {shown.map((object) => (
            <li key={object.id} data-object-id={object.id} className="flex items-center gap-2 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40"
                  style={{
                    backgroundColor:
                      object.preview.image && !object.preview.image.startsWith('data:image/svg+xml')
                        ? '#e4e7e9'
                        : object.preview.image
                          ? undefined
                          : object.preview.color,
                  }}
                >
                  {object.preview.image ? (
                    <img
                      src={object.preview.image}
                      alt=""
                      loading="lazy"
                      className="size-full object-contain p-1"
                      onError={(event) => {
                        event.currentTarget.style.visibility = 'hidden';
                      }}
                    />
                  ) : object.preview.text ? (
                    <span className="px-1 text-center text-[9px] font-semibold leading-tight text-foreground [text-shadow:0_0_3px_var(--background)]">
                      {object.preview.text}
                    </span>
                  ) : (
                    <CubeIcon size={19} className="text-muted-foreground" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <strong className="truncate text-xs font-semibold">{object.name}</strong>
                  </span>
                  <span
                    className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[9px] text-muted-foreground"
                    title={object.id}
                  >
                    <code>{object.element}</code>
                    {object.state !== 'Active' && <span>{object.state}</span>}
                  </span>
                  <span className="mt-1.5 flex flex-wrap gap-1">
                    {object.capabilities.map((kind) => (
                      <span
                        key={kind}
                        className="rounded-sm bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground"
                      >
                        {kind}
                      </span>
                    ))}
                  </span>
                </span>
              </div>
              <div className="flex shrink-0 gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Show ${object.name} (${object.id})`}
                  title="Show object"
                  onClick={() => reveal(object)}
                >
                  <EyeIcon size={15} />
                </Button>
                {onDriveTo && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Drive to ${object.name} (${object.id})`}
                    title="Drive to object"
                    onClick={() => driveTo(object)}
                  >
                    <CarProfileIcon size={15} />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!object.resettable}
                  aria-label={`Reset ${object.name} (${object.id})`}
                  title="Reset object"
                  onClick={() =>
                    setMessage(
                      objects?.reset(object.id)
                        ? `Reset ${object.name}.`
                        : 'That object is no longer available.',
                    )
                  }
                >
                  <ArrowCounterClockwiseIcon size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${object.name} (${object.id}) from simulation`}
                  title="Remove from simulation"
                  onClick={() =>
                    setMessage(
                      objects?.remove(object.id)
                        ? `Removed ${object.name} from the simulation.`
                        : 'That object is no longer available.',
                    )
                  }
                >
                  <TrashIcon size={15} />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
