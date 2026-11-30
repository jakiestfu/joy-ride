import { BrowserSession } from '@joy-ride/browser';
import { createJoyRide } from './JoyRideView';
export type { JoyRideProps, JoyRideHandle, JoyRideState } from './JoyRideView';

export const JoyRide = /* @__PURE__ */ createJoyRide((...args) => new BrowserSession(...args));
