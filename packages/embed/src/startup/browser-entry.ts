import JoyRide from '../index';
import { installDeclarativeMounts } from './script-mount';

export {
  mount,
  getActive,
  getMountPreset,
  define,
  keyboardControls,
  overlayLayers,
  overlayZIndex,
  availableVehicleTools,
  getVehiclePreset,
  listVehicleOptions,
  listVehiclePresets,
  vehicleTools,
  publicDataAttributes,
  publicDataAttributeNames,
  publicDataAttributePrefixes,
} from '../index';

if (typeof window !== 'undefined') {
  (window as Window & { JoyRide?: typeof JoyRide }).JoyRide = JoyRide;

  installDeclarativeMounts(JoyRide);
}

export default JoyRide;
