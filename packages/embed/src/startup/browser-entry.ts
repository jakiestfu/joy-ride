import JoyRide from '../index';
import { installDeclarativeMounts } from './script-mount';

if (typeof window !== 'undefined') {
  (window as Window & { JoyRide?: typeof JoyRide }).JoyRide = JoyRide;

  installDeclarativeMounts(JoyRide);
}

export default JoyRide;
