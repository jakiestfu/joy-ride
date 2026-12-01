const JoyRide = (await import('../../../packages/embed/src/index.tsx')).default;
const timings: NonNullable<Window['__drivePerf']> = {};
window.__drivePerf = timings;
const ride = JoyRide.mount({ game: { autoPaint: true } });
import.meta.hot?.dispose(() => ride.dispose());
await ride.ready;
const start = ride.player?.state.position;
setTimeout(() => {
  const waitingSteps = timings['collisions.step']?.count ?? 0;
  setTimeout(() => {
    const end = ride.player?.state.position;
    const drivingSteps = timings['collisions.step']?.count ?? 0;
    const moved = start && end ? Math.hypot(end.x - start.x, end.y - start.y) : 0;
    const result = {
      waitingSteps,
      drivingSteps,
      moved,
      pass: waitingSteps === 0 && drivingSteps > 0 && moved > 20,
    };
    document.querySelector<HTMLOutputElement>('#result')!.textContent = JSON.stringify(result);
  }, 3400);
}, 300);
