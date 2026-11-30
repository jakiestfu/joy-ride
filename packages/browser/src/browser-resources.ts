/** Resource lifetime and the browser clock belong to the runtime, independently of React. */
export class BrowserResources {
  private releases: (() => void)[] = [];
  private disposed = false;
  own(release: () => void) {
    if (this.disposed) {
      try {
        release();
      } catch (error) {
        console.error('JoyRide cleanup failed', error);
      }
    } else this.releases.push(release);
  }
  disown(release: () => void) {
    const index = this.releases.lastIndexOf(release);
    if (index >= 0) this.releases.splice(index, 1);
  }
  listen<E extends Event>(
    target: EventTarget,
    type: string,
    listener: (event: E) => void,
    options?: boolean | AddEventListenerOptions,
  ) {
    target.addEventListener(type, listener as EventListener, options);
    this.own(() => target.removeEventListener(type, listener as EventListener, options));
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const release of this.releases.splice(0).reverse()) {
      try {
        release();
      } catch (error) {
        console.error('JoyRide cleanup failed', error);
      }
    }
  }
}
