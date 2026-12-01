import { useState } from 'react';
import { PlusIcon } from '@phosphor-icons/react';
import { Button, NativeSelect, NativeSelectOption } from '@joy-ride/ui/controls';
import {
  deleteVehiclePreset,
  listVehiclePresets,
  saveVehiclePreset,
  type VehiclePreset,
} from '@joy-ride/engine/vehicles';
import { VehicleEditor } from './VehicleEditor';

export function VehicleEditorApp() {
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
    setStatus(`Saved ${next.name}.`);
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
    <main className="vehicle-editor-app">
      <header className="vehicle-editor-header">
        <div>
          <h1>Vehicle editor</h1>
          <p>Save changes in this browser, or export JSON to keep a portable copy.</p>
        </div>
        <div className="vehicle-editor-actions">
          <label>
            <span className="sr-only">Choose a vehicle</span>
            <NativeSelect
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
            <PlusIcon /> New vehicle
          </Button>
          <a href="/" target="_blank" rel="noreferrer">
            Open playground ↗
          </a>
        </div>
      </header>
      <p className="vehicle-editor-status" role="status">
        {status || (creating ? `New vehicle based on ${preset.name}` : `Editing ${preset.name}`)}
      </p>
      <div className="vehicle-editor-workspace">
        <VehicleEditor
          key={`${preset.id}:${creating}:${revision}`}
          preset={preset}
          createNew={creating}
          garage={garage}
          onSave={save}
          onDelete={remove}
          onClose={() => {
            reset();
            setStatus('Changes discarded.');
          }}
        />
      </div>
    </main>
  );
}
