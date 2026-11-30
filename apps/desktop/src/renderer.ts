import joyRide, { type RideController } from '@joy-ride/embed';
let controller: RideController | null = null;

function whenReady(action: (ready: RideController) => void) {
  const current = controller;
  if (!current) return;
  void current.ready.then(
    () => {
      if (controller === current) action(current);
    },
    (error) => {
      if (controller === current) console.error('Desktop playground could not start.', error);
    },
  );
}

function mount() {
  if (controller) return;
  controller = joyRide.mount({
    host: { shadowDom: true },
    game: { showHealthBars: false, idleSound: false, viewportWalls: true },
  });
  controller.on('dispose', () => {
    controller = null;
    window.joyRideDesktop.hide();
  });
}

window.joyRideDesktop.onShow(mount);
window.joyRideDesktop.onConfigure(() => {
  mount();
  whenReady((ready) => ready.openConfigure());
});

mount();
