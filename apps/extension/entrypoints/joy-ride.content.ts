import joyRide, { type RideController } from '@joy-ride/embed';
import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

const TOGGLE = 'joy-ride:toggle';

export default defineContentScript({
  registration: 'runtime',
  main() {
    let controller: RideController | null = null;
    const start = () => {
      controller = joyRide.mount({ host: { shadowDom: true } });
      controller.on('dispose', () => {
        controller = null;
      });
    };
    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message !== TOGGLE) return false;
      if (controller) {
        controller.dispose();
        controller = null;
      } else start();
      sendResponse({ active: controller !== null });
      return false;
    });
    start();
  },
});
