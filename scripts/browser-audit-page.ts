import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { expect as playwrightExpect } from 'playwright/test';

// Retry observations, never the user action. A slow browser gets time to finish;
// a missing handler or invalid target still fails within a bounded deadline.
export const expectBrowser = playwrightExpect.configure({ timeout: 15_000 });

export async function createAuditPage(
  browser: Browser,
  options: BrowserContextOptions,
  artifacts?: string,
) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(30_000);
  if (artifacts) await page.context().tracing.start({ screenshots: true, snapshots: true });
  return page;
}

export async function saveAuditFailure(page: Page, artifacts: string | undefined, name: string) {
  if (!artifacts) return;
  await mkdir(artifacts, { recursive: true });
  // Diagnostics must not replace the assertion that failed, even after a crash/disposal.
  await Promise.allSettled([
    page.context().tracing.stop({ path: join(artifacts, `${name}-trace.zip`) }),
    page.screenshot({ path: join(artifacts, `${name}.png`), timeout: 5000 }),
    page
      .evaluate(() => {
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return {
          url: location.href,
          activeElement: active?.outerHTML,
          ready: window.focusAudit?.ready,
          readyError: window.focusAudit?.readyError,
          anchor: window.focusAudit?.ride.getCarAnchor(),
          speedMps: window.focusAudit?.ride.player?.state.speedMps,
          scroll: { x: scrollX, y: scrollY },
        };
      })
      .then((state) => writeFile(join(artifacts, `${name}.json`), JSON.stringify(state, null, 2))),
  ]);
}
