import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { browserFixtureOrigin, startBrowserFixtures } from './browser-fixtures.ts';
import { chromium, firefox, webkit } from 'playwright';
import type { Browser, BrowserType, LaunchOptions } from 'playwright';
import { auditVirtualCamera } from './virtual-camera-audit.ts';
import { auditFocusedDriving } from './focus-audit.ts';
import { auditVehicleImageReadiness } from './vehicle-image-audit.ts';
import { auditSvgVehicleOcclusion } from './svg-occlusion-audit.ts';

type BrowserName = 'chromium' | 'chrome' | 'firefox' | 'webkit';
interface ShadowReport {
  imageLoaded: boolean;
  softEdgePass: boolean;
  soft: { leftTransitionPx: number; rightTransitionPx: number };
}
interface ArticleReport {
  environment: { gpuRenderer: string };
  workloadValid: boolean;
  idle: { fps: number };
  driving: { fps: number };
  fire: { fps: number; gpuTimingSupported: boolean };
}
interface BrowserReport {
  version?: string;
  errors?: string[];
  shadow?: ShadowReport;
  article?: ArticleReport;
  focus?: Awaited<ReturnType<typeof auditFocusedDriving>>;
  virtualCamera?: Awaited<ReturnType<typeof auditVirtualCamera>>;
  vehicleImages?: Awaited<ReturnType<typeof auditVehicleImageReadiness>>;
  svgOcclusion?: Awaited<ReturnType<typeof auditSvgVehicleOcclusion>>;
  softwareGpu?: boolean;
  error?: string;
}

const browsers: Record<BrowserName, { type: BrowserType; launch?: LaunchOptions }> = {
  chromium: { type: chromium },
  chrome: { type: chromium, launch: { channel: 'chrome' } },
  firefox: { type: firefox },
  webkit: { type: webkit },
};
const option = (name: string) =>
  process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
function isBrowserName(name: string): name is BrowserName {
  return Object.hasOwn(browsers, name);
}
const names = (option('browsers') ?? 'chromium,firefox,webkit').split(',').map((name) => {
  assert.ok(isBrowserName(name), `Unknown browser: ${name}`);
  return name;
});
const visualOnly = process.argv.includes('--visual-only');
const output = resolve(option('output') ?? join(tmpdir(), 'joy-ride-browser-audit'));
const fixture = `${browserFixtureOrigin}/fixtures/`;
const shadowUrl = `${fixture}shadow-audit.html`;
const articleUrl = `${fixture}article-performance.html?window=fire`;

await mkdir(output, { recursive: true });
const report = {
  date: new Date().toISOString(),
  machine: { platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model },
  fixture: { viewport: { width: 1280, height: 720 }, dpr: 1, articleUrl, shadowUrl },
  browsers: {} as Partial<Record<BrowserName, BrowserReport>>,
};
let failures = 0;
const fixtures = await startBrowserFixtures();
try {
  for (const name of names) {
    let browser: Browser | undefined;
    try {
      browser = await browsers[name].type.launch({ headless: true, ...browsers[name].launch });
      const entry: BrowserReport = { version: browser.version() };
      report.browsers[name] = entry;
      const page = await browser.newPage({
        viewport: report.fixture.viewport,
        deviceScaleFactor: report.fixture.dpr,
        reducedMotion: 'reduce',
      });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      entry.errors = errors;

      await page.goto(shadowUrl, { waitUntil: 'load' });
      await page.waitForFunction(
        'document.querySelector("#result")?.textContent?.startsWith("{")',
        null,
        { timeout: 20_000 },
      );
      const shadow: ShadowReport = JSON.parse(await page.locator('#result').innerText());
      entry.shadow = shadow;
      await page.locator('#scene').screenshot({ path: join(output, `${name}-shadow.png`) });
      assert.ok(shadow.imageLoaded, `${name}: vehicle image did not load`);
      assert.ok(
        shadow.softEdgePass,
        `${name}: baked vehicle shadow has a hard edge ` +
          `(${shadow.soft.leftTransitionPx}/${shadow.soft.rightTransitionPx}px)`,
      );

      entry.virtualCamera = await auditVirtualCamera(
        browser,
        browserFixtureOrigin,
        join(output, `${name}-camera`),
      );
      entry.focus = await auditFocusedDriving(
        browser,
        browserFixtureOrigin,
        join(output, `${name}-focus`),
      );
      entry.vehicleImages = await auditVehicleImageReadiness(
        browser,
        browserFixtureOrigin,
        join(output, `${name}-images`),
      );
      entry.svgOcclusion = await auditSvgVehicleOcclusion(browser, browserFixtureOrigin);

      let article: ArticleReport | undefined;
      if (!visualOnly) {
        await page.goto(articleUrl, { waitUntil: 'load' });
        await page.waitForFunction('!document.querySelector("#measure")?.disabled', null, {
          timeout: 30_000,
        });
        await page.getByRole('button', { name: 'Measure article' }).click();
        await page.waitForFunction(
          'document.querySelector("#result")?.textContent?.startsWith("{")',
          null,
          { timeout: 65_000 },
        );
        article = JSON.parse(await page.locator('#result').innerText()) as ArticleReport;
        entry.article = article;
        entry.softwareGpu = /SwiftShader|llvmpipe|software rasterizer|WebGL2 unavailable/i.test(
          article.environment.gpuRenderer,
        );
        assert.ok(article.workloadValid, `${name}: article workload was invalid`);
      }
      assert.equal(errors.length, 0, `${name}: browser reported errors: ${errors.join('; ')}`);
      console.log(
        `${name} ${browser.version()}: shadow ${shadow.soft.leftTransitionPx}/${shadow.soft.rightTransitionPx}px; ` +
          (article
            ? `idle ${article.idle.fps.toFixed(1)}, driving ${article.driving.fps.toFixed(1)}, ` +
              `fire ${article.fire.fps.toFixed(1)} FPS; ` +
              `${entry.softwareGpu ? 'software GPU' : 'hardware GPU'}; ` +
              `GPU timing ${article.fire.gpuTimingSupported}`
            : 'visual and focused driving accessibility checks passed'),
      );
    } catch (error) {
      failures++;
      report.browsers[name] = { ...report.browsers[name], error: String(error) };
      console.error(`${name}: ${error}`);
    } finally {
      await browser?.close();
    }
  }
} finally {
  await fixtures.close();
}
await writeFile(join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`Saved browser audit to ${output}`);
if (failures) process.exitCode = 1;
