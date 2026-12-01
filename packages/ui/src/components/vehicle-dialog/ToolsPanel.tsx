import type { VehicleToolDefinition } from '@joy-ride/engine/vehicles';
import { Kbd, KbdGroup } from '../ui/kbd';
export function ToolsPanel({ tools }: { tools: readonly VehicleToolDefinition[] }) {
  return (
    <section className="min-h-full space-y-3 px-3 py-2.5 text-xs">
      <h2 className="font-mono text-xs font-semibold uppercase">Tools</h2>
      <p className="text-muted-foreground">Hold a shortcut while driving.</p>
      <div className="grid gap-1.5">
        {tools.map((tool) => (
          <div
            key={tool.id}
            className="joy-pause-tool flex items-center gap-2 rounded-sm border border-border px-2 py-1.5"
          >
            <KbdGroup className="shrink-0">
              {tool.keys.map((key, index) => (
                <span key={key} className="inline-flex items-center gap-1">
                  {index > 0 && <span aria-hidden="true">/</span>}
                  <Kbd>{key}</Kbd>
                </span>
              ))}
            </KbdGroup>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
              <span className="font-semibold">{tool.label}</span>
              <span className="truncate text-muted-foreground">{tool.description}</span>
            </div>
          </div>
        ))}
      </div>
      {!tools.length && (
        <p className="text-muted-foreground">No tools are enabled for this world.</p>
      )}
    </section>
  );
}
