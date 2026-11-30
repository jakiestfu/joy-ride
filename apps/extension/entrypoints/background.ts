import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

const TOGGLE = 'joy-ride:toggle';
const CONTENT_SCRIPT = '/content-scripts/joy-ride.js';

export default defineBackground(() => {
  const action = browser.action ?? browser.browserAction;
  action.onClicked.addListener(async (tab) => {
    if (tab.id === undefined) return;
    try {
      // An already loaded tab retains its content script after the car quits.
      await browser.tabs.sendMessage(tab.id, TOGGLE);
    } catch {
      // First click: activeTab grants access only to this tab.
      try {
        await browser.scripting.executeScript({
          target: { tabId: tab.id },
          files: [CONTENT_SCRIPT],
        });
      } catch (error) {
        console.warn('Joy Ride cannot run on this page.', error);
      }
    }
  });
});
