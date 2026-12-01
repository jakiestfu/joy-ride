import { keyboardControls } from '@joy-ride/engine/input';
import {
  vehicleTools,
  type VehicleToolDefinition,
  type numberedVehicleSlots,
} from '@joy-ride/engine/vehicles';
import { Kbd, KbdGroup } from '../ui/kbd';

type Assignment = ReturnType<typeof numberedVehicleSlots>[number];

export function visibleKeyboardControls(
  tools: readonly VehicleToolDefinition[],
  assignments: readonly Assignment[],
) {
  const enabled = new Set(tools.map((tool) => tool.id));
  return keyboardControls.flatMap((control) => {
    if (control.id === 'boost' && !enabled.has('boost')) return [];
    if (!control.id.startsWith('slot')) return [control];
    const assignment = assignments.find(({ number }) => `slot${number}` === control.id);
    if (!assignment) return [];
    const tool = vehicleTools.find(({ id }) => id === assignment.slot.action);
    const label =
      assignment.slot.action === 'eject'
        ? `Pour ${assignment.slot.liquid}`
        : (tool?.label ?? 'Use tool');
    return [{ ...control, label }];
  });
}

export function ControlsPanel({
  tools,
  assignments,
}: {
  tools: readonly VehicleToolDefinition[];
  assignments: readonly Assignment[];
}) {
  return (
    <section className="min-h-full text-sm">
      <div className="mb-3 text-xs font-semibold text-muted-foreground">Keyboard shortcuts</div>
      <div className="grid grid-cols-1 gap-x-7 gap-y-1 min-[601px]:grid-cols-2">
        {visibleKeyboardControls(tools, assignments).map((control) => (
          <div
            key={control.id}
            className="flex min-w-0 items-center justify-between gap-2 border-b border-border/60 py-2"
          >
            <span className="text-muted-foreground">{control.label}</span>
            <KbdGroup className="shrink-0">
              {control.keys.map((key, index) => (
                <span key={key} className="inline-flex items-center gap-1">
                  {index > 0 && <span aria-hidden="true">/</span>}
                  <Kbd>{key}</Kbd>
                </span>
              ))}
            </KbdGroup>
          </div>
        ))}
      </div>
    </section>
  );
}
