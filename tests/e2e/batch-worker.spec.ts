import { test, expect, type Page } from '@playwright/test';
import JSZip from 'jszip';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { APP_URL, setupGeneratorPage } from './utils/generator';

function decodePng(buffer: Uint8Array): string | null {
  const png = PNG.sync.read(Buffer.from(buffer));
  const code = jsQR(Uint8ClampedArray.from(png.data), png.width, png.height);
  return code?.data ?? null;
}

async function decodeSvg(page: Page, svg: string, size = 640): Promise<string | null> {
  const dataUrl = await page.evaluate(
    async ({ markup, side }) => {
      const image = new Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('svg image load failed'));
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
      });
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, side, side);
      context.drawImage(image, 0, 0, side, side);
      return canvas.toDataURL('image/png');
    },
    { markup: svg, side: size }
  );
  if (!dataUrl) return null;
  return decodePng(Buffer.from(dataUrl.split(',')[1], 'base64'));
}

async function openBatchTab(page: Page): Promise<void> {
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: /Пакет/ }).click();
  await expect(page.getByRole('heading', { name: 'Массовая генерация' })).toBeVisible();
}

async function uploadCsv(page: Page, csv: string): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles({
    name: 'batch.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8')
  });
}

async function generateZip(page: Page): Promise<JSZip> {
  await page.getByRole('button', { name: /Сформировать ZIP/ }).click();
  const downloadButton = page.getByRole('button', { name: 'Скачать ZIP' });
  await expect(downloadButton).toBeVisible({ timeout: 45_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk));
  }
  return JSZip.loadAsync(Buffer.concat(chunks));
}

test.describe('Batch worker (real browser Web Worker)', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await setupGeneratorPage(page, testInfo);
  });

  test('D05: default PNG batch produces a scannable PNG, not an errors.txt-only ZIP', async ({ page }) => {
    await openBatchTab(page);
    await uploadCsv(page, 'type,text,slug\ntext,Hello,hello\n');
    await expect(page.getByRole('button', { name: /Сформировать ZIP \(1\)/ })).toBeEnabled();

    const zip = await generateZip(page);

    expect(Object.keys(zip.files)).toEqual(['0001_text_hello.png']);
    await expect(page.locator('.error-text')).toHaveCount(0);
    const png = await zip.file('0001_text_hello.png')!.async('uint8array');
    expect(decodePng(png)).toBe('Hello');
  });

  test('PNG batch: every row decodes to its exact payload, UTF-8 included', async ({ page }) => {
    await openBatchTab(page);
    await uploadCsv(
      page,
      ['type,text,slug', 'text,Привет мир,ru', 'text,12345678,digits', 'text,https://example.com/a?b=1,link'].join('\n')
    );

    const zip = await generateZip(page);

    expect(Object.keys(zip.files).sort()).toEqual([
      '0001_text_ru.png',
      '0002_text_digits.png',
      '0003_text_link.png'
    ]);
    expect(decodePng(await zip.file('0001_text_ru.png')!.async('uint8array'))).toBe('Привет мир');
    expect(decodePng(await zip.file('0002_text_digits.png')!.async('uint8array'))).toBe('12345678');
    expect(decodePng(await zip.file('0003_text_link.png')!.async('uint8array'))).toBe(
      'https://example.com/a?b=1'
    );
  });

  test('SVG batch produces svg files without errors.txt', async ({ page }) => {
    await openBatchTab(page);
    await uploadCsv(page, ['type,text,slug', 'text,Hello,hello', 'text,Привет мир,ru'].join('\n'));
    await page.locator('.batch__options select').first().selectOption('svg');

    const zip = await generateZip(page);

    expect(Object.keys(zip.files).sort()).toEqual(['0001_text_hello.svg', '0002_text_ru.svg']);
    const hello = await zip.file('0001_text_hello.svg')!.async('string');
    const russian = await zip.file('0002_text_ru.svg')!.async('string');
    expect(hello).toMatch(/^<svg/);
    expect(await decodeSvg(page, hello)).toBe('Hello');
    expect(await decodeSvg(page, russian)).toBe('Привет мир');
  });

  test('large PNG job keeps the page responsive and yields all rows', async ({ page }) => {
    test.setTimeout(180_000);
    const rowCount = 1000;
    const lines = ['type,text,slug'];
    for (let row = 1; row <= rowCount; row += 1) {
      lines.push(`text,item-${row},s${row}`);
    }

    await openBatchTab(page);
    await uploadCsv(page, lines.join('\n'));
    await expect(page.getByRole('button', { name: new RegExp(`Сформировать ZIP \\(${rowCount}\\)`) })).toBeEnabled();

    await page.evaluate(() => {
      const probe = { longestGap: 0, ticks: 0, last: performance.now(), stop: false };
      (window as unknown as { __probe: typeof probe }).__probe = probe;
      const tick = () => {
        const now = performance.now();
        probe.longestGap = Math.max(probe.longestGap, now - probe.last);
        probe.last = now;
        probe.ticks += 1;
        if (!probe.stop) setTimeout(tick, 10);
      };
      tick();
    });

    const zip = await generateZip(page);

    const probe = await page.evaluate(() => {
      const state = (window as unknown as { __probe: { longestGap: number; ticks: number; stop: boolean } }).__probe;
      state.stop = true;
      return { longestGap: state.longestGap, ticks: state.ticks };
    });

    expect(Object.keys(zip.files)).toHaveLength(rowCount);
    expect(decodePng(await zip.file('1000_text_s1000.png')!.async('uint8array'))).toBe('item-1000');
    expect(probe.ticks).toBeGreaterThan(20);
    expect(probe.longestGap).toBeLessThan(1_500);
  });
});
