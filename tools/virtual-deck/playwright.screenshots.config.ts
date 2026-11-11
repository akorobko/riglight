// The screenshots of the README, the setup guide and the website: npm run screenshots. They run
// the virtual deck as an XL and as a 15-key deck and save to docs/images/. Not part of
// `npm run e2e`: they only take pictures.
//
// PLAYWRIGHT_CHROMIUM names a Chromium to use instead of Playwright's own, as in
// playwright.config.ts.
import { defineConfig } from '@playwright/test';

const XL = 4181;
const MK2 = 4182;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM;

const server = (port: number, deck: string) => ({
  command: `node src/cli.ts --port ${String(port)} --deck ${deck}`,
  cwd: import.meta.dirname,
  url: `http://127.0.0.1:${String(port)}/`,
  reuseExistingServer: false,
  timeout: 30_000,
});

export default defineConfig({
  testDir: './screenshots',
  outputDir: './test-results',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    viewport: { width: 980, height: 620 },
    deviceScaleFactor: 2,
    trace: 'off',
    ...(executablePath !== undefined && { launchOptions: { executablePath } }),
  },
  projects: [
    {
      name: 'xl',
      testMatch: 'xl.spec.ts',
      use: { browserName: 'chromium', baseURL: `http://127.0.0.1:${String(XL)}/` },
    },
    {
      name: 'mk2',
      testMatch: 'mk2.spec.ts',
      use: { browserName: 'chromium', baseURL: `http://127.0.0.1:${String(MK2)}/` },
    },
  ],
  webServer: [server(XL, 'xl'), server(MK2, '15')],
});
