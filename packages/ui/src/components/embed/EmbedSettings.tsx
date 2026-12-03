import { useState } from 'react';
import {
  coreOptionEntries,
  defaultDriveSettings,
  runtimeOptions,
  sfwRuntimeOptions,
  updateRuntimeOptions,
  type RuntimeOptionsPatch,
  type OptionCategory,
} from '@joy-ride/engine/playground';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion';
import { Button } from '../ui/button';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { OptionControl } from '../settings/OptionControl';

export type EmbedConfiguration = RuntimeOptionsPatch;
const categories = {
  game: { title: 'Game', description: 'Visuals, sound, performance, tools, and rules' },
  dialog: { title: 'Dialog', description: 'Appearance, visible tabs, and visitor settings access' },
} as const satisfies Record<OptionCategory, { title: string; description: string }>;
export function EmbedSettings({
  value,
  onChange,
}: {
  value: EmbedConfiguration;
  onChange: (value: EmbedConfiguration) => void;
}) {
  const [portal, setPortal] = useState<ShadowRoot>();
  const resolved = runtimeOptions(updateRuntimeOptions(defaultDriveSettings, value));
  const change = (group: keyof RuntimeOptionsPatch, key: string, next: unknown) =>
    onChange({ ...value, [group]: { ...value[group], [key]: next } });
  const applySfw = () => {
    const next = { ...value };
    for (const group of Object.keys(sfwRuntimeOptions) as (keyof RuntimeOptionsPatch)[])
      Object.assign(next, { [group]: { ...next[group], ...sfwRuntimeOptions[group] } });
    onChange(next);
  };
  return (
    <section
      aria-label="Installation options"
      className="space-y-3 py-2 text-xs"
      ref={(node) => {
        const root = node?.getRootNode();
        if (root instanceof ShadowRoot && root !== portal) setPortal(root);
      }}
    >
      <Card size="sm" className="gap-0 bg-muted/30">
        <CardHeader className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
          <CardTitle>Configure installation</CardTitle>
          <CardDescription>Choose the experience and what visitors can change.</CardDescription>
          <CardAction>
            <Button variant="outline" size="sm" onClick={applySfw}>
              Use SFW defaults
            </Button>
          </CardAction>
        </CardHeader>
      </Card>
      <Accordion defaultValue={[]} className="gap-2">
        {(Object.keys(categories) as OptionCategory[]).map((category) => (
          <AccordionItem
            key={category}
            value={category}
            className="rounded-lg border bg-card/40 px-3"
          >
            <AccordionTrigger className="py-3 hover:no-underline">
              <span className="grid gap-1">
                <span>{categories[category].title}</span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  {categories[category].description}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="divide-y border-t">
                {coreOptionEntries
                  .filter((entry) => entry.category === category)
                  .map((entry) => {
                    const id = `embed-${entry.category}-${entry.key}`;
                    const current = (
                      resolved[entry.category] as unknown as Record<string, unknown>
                    )[entry.key];
                    const complex = ['hint', 'tabs'].includes(entry.control);
                    return (
                      <div
                        key={entry.key}
                        className={
                          complex
                            ? 'grid gap-3 py-3'
                            : 'flex items-center justify-between gap-4 py-3'
                        }
                      >
                        <label htmlFor={id} className="grid min-w-0 gap-1 font-medium">
                          <span>{entry.label}</span>
                          {entry.help && (
                            <span className="max-w-72 font-normal text-muted-foreground">
                              {entry.help}
                            </span>
                          )}
                        </label>
                        <OptionControl
                          id={id}
                          entry={entry}
                          value={current}
                          container={portal}
                          onChange={(next) => change(entry.category, entry.key, next)}
                        />
                      </div>
                    );
                  })}
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
