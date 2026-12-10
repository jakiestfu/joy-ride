import { useState } from 'react';
import { PlusIcon } from '@phosphor-icons/react';
import { Button, NativeSelect, NativeSelectOption } from '@joy-ride/ui/controls';
import {
  deleteVehiclePreset,
  listVehiclePresets,
  saveVehiclePreset,
  type VehiclePreset,
} from '@joy-ride/engine/vehicles';
import { VehicleEditor } from './vehicle-editor';

export function VehicleEditorApp({ imagePrompt }: { imagePrompt: string }) {
  const [garage, setGarage] = useState(listVehiclePresets);
  const [selected, setSelected] = useState(garage[0].id);
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState('');
  const preset = garage.find((item) => item.id === selected) ?? garage[0];
  const reset = () => {
    setCreating(false);
    setRevision((value) => value + 1);
  };
  const save = (next: VehiclePreset) => {
    saveVehiclePreset(next);
    setGarage(listVehiclePresets());
    setSelected(next.id);
    reset();
    setStatus(
      `Saved ${next.name} in this browser. It is available in the playground’s vehicle picker.`,
    );
  };
  const remove = (id: string) => {
    deleteVehiclePreset(id);
    const next = listVehiclePresets();
    setGarage(next);
    setSelected(next.some((item) => item.id === id) ? id : next[0].id);
    reset();
    setStatus('Vehicle library updated.');
  };
  return (
    <section aria-label="Vehicle workspace">
      <VehicleEditor
        key={`${preset.id}:${creating}:${revision}`}
        preset={preset}
        imagePrompt={imagePrompt}
        createNew={creating}
        garage={garage}
        onSave={save}
        onDelete={remove}
        status={
          status || (creating ? `New vehicle based on ${preset.name}` : `Editing ${preset.name}`)
        }
        onClose={() => {
          reset();
          setStatus('Changes discarded.');
        }}
        library={
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <label>
              <span className="sr-only">Choose a base vehicle</span>
              <NativeSelect
                className="max-w-full w-64"
                value={preset.id}
                onChange={(event) => {
                  setSelected(event.target.value);
                  reset();
                  setStatus('');
                }}
              >
                {garage.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <Button
              variant="outline"
              onClick={() => {
                setCreating(true);
                setRevision((value) => value + 1);
                setStatus('');
              }}
            >
              <PlusIcon />
              New vehicle
            </Button>
          </div>
        }
      />
    </section>
  );
}
