import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const JSZip = require("jszip");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const browserQRCode = require("qrcode/lib/browser.js");

class FakeOffscreenCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.image = null;
  }

  getContext(kind) {
    assert.equal(kind, "2d");
    return {
      clearRect: () => {},
      createImageData: (width, height) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4)
      }),
      putImageData: (image) => {
        this.image = image;
      }
    };
  }

  async convertToBlob({ type }) {
    assert.equal(type, "image/png");
    const png = new PNG({ width: this.image.width, height: this.image.height });
    png.data = Buffer.from(this.image.data);
    return new Blob([PNG.sync.write(png)], { type });
  }
}

async function loadWorker({
  withOffscreenCanvas = true,
  offscreenCanvas = FakeOffscreenCanvas,
  zipFactory = JSZip,
  qrcodeModule = browserQRCode
} = {}) {
  const workerUrl = new URL("../src/workers/batchGenerator.worker.ts", import.meta.url);
  const source = await readFile(workerUrl, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2019,
      esModuleInterop: true
    },
    fileName: fileURLToPath(workerUrl)
  });

  const messages = [];
  const workerSelf = { postMessage: (message) => messages.push(message), onmessage: null };
  if (withOffscreenCanvas) {
    workerSelf.OffscreenCanvas = offscreenCanvas;
  }

  const shimmedRequire = (id) => {
    if (id === "qrcode") return qrcodeModule;
    if (id === "jszip") return zipFactory;
    return require(id);
  };

  const moduleScope = { exports: {} };
  const factory = vm.runInThisContext(
    `(function (module, exports, require, self) {${transpiled.outputText}\n})`,
    { filename: "batchGenerator.worker.ts" }
  );
  factory(moduleScope, moduleScope.exports, shimmedRequire, workerSelf);

  assert.equal(typeof workerSelf.onmessage, "function", "worker must register onmessage");
  return { workerSelf, messages };
}

const baseOptions = {
  errorCorrection: "M",
  margin: 4,
  size: 400,
  foreground: "#000000",
  background: "#ffffff",
  chunk: 250
};

const makeItems = (count, prefix = "row") =>
  Array.from({ length: count }, (_, position) => ({
    index: position + 1,
    type: "text",
    payload: `${prefix}-${position + 1}`,
    slug: `${prefix}-${position + 1}`
  }));

async function runJob(worker, job) {
  await worker.workerSelf.onmessage({ data: job });
  return worker.messages;
}

async function openZip(blob) {
  return JSZip.loadAsync(await blob.arrayBuffer());
}

function decodePng(buffer) {
  const png = PNG.sync.read(Buffer.from(buffer));
  const code = jsQR(Uint8ClampedArray.from(png.data), png.width, png.height);
  return code?.data ?? null;
}

function rasterizeSvg(svg, scale = 8) {
  const viewBox = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(viewBox, "svg has viewBox");
  const modules = Number(viewBox[1]);
  const side = modules * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  const pathData = svg.match(/<path stroke="[^"]+" d="([^"]*)"/);
  assert.ok(pathData, "svg has module path");
  let currentX = 0;
  let currentY = 0;
  for (const [, command, first, second] of pathData[1].matchAll(/([Mmh])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    if (command === "M") {
      currentX = Number(first);
      currentY = Number(second);
    } else if (command === "m") {
      currentX += Number(first);
      currentY += Number(second);
    } else {
      const row = Math.floor(currentY);
      const length = Number(first);
      for (let pixelY = row * scale; pixelY < (row + 1) * scale; pixelY += 1) {
        for (let pixelX = currentX * scale; pixelX < (currentX + length) * scale; pixelX += 1) {
          const offset = (pixelY * side + pixelX) * 4;
          pixels[offset] = 0;
          pixels[offset + 1] = 0;
          pixels[offset + 2] = 0;
        }
      }
      currentX += length;
    }
  }
  return jsQR(pixels, side, side)?.data ?? null;
}

const foreignError = (message) => vm.runInNewContext(`new Error(${JSON.stringify(message)})`);

test("worker PNG batch works with the browser qrcode entry (no DOM canvas) — D05", async () => {
  assert.equal(typeof document, "undefined", "harness must run without document like a real worker");
  const worker = await loadWorker();
  const messages = await runJob(worker, {
    id: "png-1",
    format: "png",
    options: baseOptions,
    items: [{ index: 1, type: "text", payload: "Hello", slug: "hello" }]
  });

  const done = messages.at(-1);
  assert.equal(done.done, true, JSON.stringify(messages));
  assert.equal(done.failed, 0);

  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files), ["0001_text_hello.png"]);
  assert.equal(zip.file("errors.txt"), null);
  const png = await zip.file("0001_text_hello.png").async("uint8array");
  assert.equal(decodePng(png), "Hello");
});

test("worker PNG decodes every row, including UTF-8 payloads, with custom colors", async () => {
  const worker = await loadWorker();
  const payloads = ["https://example.com/a", "Привет, мир ✓", "12345678"];
  const messages = await runJob(worker, {
    id: "png-utf8",
    format: "png",
    options: { ...baseOptions, errorCorrection: "H", size: 600, foreground: "#0b1220", background: "#ffffff" },
    items: payloads.map((payload, position) => ({
      index: position + 1,
      type: "text",
      payload,
      slug: `item-${position + 1}`
    }))
  });

  const done = messages.at(-1);
  assert.equal(done.failed, 0, JSON.stringify(messages));
  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files).sort(), [
    "0001_text_item-1.png",
    "0002_text_item-2.png",
    "0003_text_item-3.png"
  ]);
  for (const [position, payload] of payloads.entries()) {
    const png = await zip.file(`000${position + 1}_text_item-${position + 1}.png`).async("uint8array");
    assert.equal(decodePng(png), payload);
  }
});

test("worker SVG batch writes valid svg files and options reach the svg", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const messages = await runJob(worker, {
    id: "svg-1",
    format: "svg",
    options: { ...baseOptions, foreground: "#112233", background: "#ffeedd" },
    items: [{ index: 7, type: "url", payload: "https://example.com", slug: "site" }]
  });

  const done = messages.at(-1);
  assert.equal(done.done, true, JSON.stringify(messages));
  assert.equal(done.failed, 0);
  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files), ["0007_url_site.svg"]);
  const svg = await zip.file("0007_url_site.svg").async("string");
  assert.match(svg, /^<svg/);
  assert.match(svg, /#112233/);
  assert.match(svg, /#ffeedd/);
});

test("progress is posted per chunk and always at the end, ids are preserved", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const messages = await runJob(worker, {
    id: "progress-1",
    format: "svg",
    options: { ...baseOptions, chunk: 2 },
    items: makeItems(5)
  });

  const progress = messages.filter((message) => "progress" in message);
  assert.deepEqual(
    progress.map((message) => [message.processed, message.total, message.progress]),
    [
      [2, 5, 0.4],
      [4, 5, 0.8],
      [5, 5, 1]
    ]
  );
  assert.ok(messages.every((message) => message.id === "progress-1"));
  assert.equal(messages.length, 4);
  assert.equal(messages.at(-1).done, true);
});

test("falsy chunk falls back to 250 and chunk below 1 is clamped", async () => {
  const defaultWorker = await loadWorker({ withOffscreenCanvas: false });
  const defaultMessages = await runJob(defaultWorker, {
    id: "chunk-default",
    format: "svg",
    options: { ...baseOptions, chunk: 0 },
    items: makeItems(3)
  });
  assert.deepEqual(
    defaultMessages.filter((message) => "progress" in message).map((message) => message.processed),
    [3]
  );

  const clampedWorker = await loadWorker({ withOffscreenCanvas: false });
  const clampedMessages = await runJob(clampedWorker, {
    id: "chunk-negative",
    format: "svg",
    options: { ...baseOptions, chunk: -5 },
    items: makeItems(3)
  });
  assert.deepEqual(
    clampedMessages.filter((message) => "progress" in message).map((message) => message.processed),
    [1, 2, 3]
  );
});

test("per-row isolation: an oversized row fails, others stay, errors.txt lists it (PNG)", async () => {
  const worker = await loadWorker();
  const items = makeItems(3);
  items[1].payload = "x".repeat(2900);
  const messages = await runJob(worker, {
    id: "mixed-png",
    format: "png",
    options: { ...baseOptions, errorCorrection: "H" },
    items
  });

  const done = messages.at(-1);
  assert.equal(done.done, true, JSON.stringify(messages));
  assert.equal(done.failed, 1);
  assert.equal(messages.filter((message) => "progress" in message).at(-1).processed, 3);

  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files).sort(), [
    "0001_text_row-1.png",
    "0003_text_row-3.png",
    "errors.txt"
  ]);
  const errors = await zip.file("errors.txt").async("string");
  assert.match(errors, /^0002_text_row-2\.png: .+/);
  assert.equal(errors.split("\n").length, 1);
  assert.equal(decodePng(await zip.file("0003_text_row-3.png").async("uint8array")), "row-3");
});

test("per-row isolation for SVG and multi-line errors.txt", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const items = makeItems(4);
  items[0].payload = "x".repeat(2900);
  items[3].payload = "y".repeat(2900);
  const messages = await runJob(worker, {
    id: "mixed-svg",
    format: "svg",
    options: { ...baseOptions, errorCorrection: "H" },
    items
  });

  const done = messages.at(-1);
  assert.equal(done.failed, 2);
  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files).sort(), [
    "0002_text_row-2.svg",
    "0003_text_row-3.svg",
    "errors.txt"
  ]);
  const lines = (await zip.file("errors.txt").async("string")).split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^0001_text_row-1\.svg: /);
  assert.match(lines[1], /^0004_text_row-4\.svg: /);
});

test("when every row fails the ZIP holds only errors.txt and done reports all failed", async () => {
  const worker = await loadWorker();
  const items = makeItems(2).map((item) => ({ ...item, payload: "z".repeat(3000) }));
  const messages = await runJob(worker, {
    id: "all-failed",
    format: "png",
    options: { ...baseOptions, errorCorrection: "H" },
    items
  });

  const done = messages.at(-1);
  assert.equal(done.done, true);
  assert.equal(done.failed, 2);
  const zip = await openZip(done.blob);
  assert.deepEqual(Object.keys(zip.files), ["errors.txt"]);
});

test("invalid color fails only that job's rows and is reported per row", async () => {
  const worker = await loadWorker();
  const messages = await runJob(worker, {
    id: "bad-color",
    format: "png",
    options: { ...baseOptions, foreground: "not-a-color" },
    items: makeItems(2)
  });

  const done = messages.at(-1);
  assert.equal(done.failed, 2);
  const zip = await openZip(done.blob);
  const errors = await zip.file("errors.txt").async("string");
  assert.match(errors, /Invalid hex color/);
});

test("PNG without OffscreenCanvas is a fatal error, not a ZIP of per-row failures", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const messages = await runJob(worker, {
    id: "no-canvas",
    format: "png",
    options: baseOptions,
    items: makeItems(2)
  });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, "no-canvas");
  assert.match(messages[0].error, /^PNG недоступен: .*OffscreenCanvas.*SVG/);
});

test("fatal error: malformed job yields an error response with the job id", async () => {
  const worker = await loadWorker();
  const messages = await runJob(worker, { id: "broken", format: "png", options: baseOptions });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, "broken");
  assert.equal(typeof messages[0].error, "string");
  assert.ok(messages[0].error.length > 0);
});

test("fatal error: ZIP generation failure is reported as error, no done", async () => {
  class FailingZip extends JSZip {
    generateAsync() {
      return Promise.reject(new Error("zip exploded"));
    }
  }
  const worker = await loadWorker({ withOffscreenCanvas: false, zipFactory: FailingZip });
  const messages = await runJob(worker, {
    id: "zip-fail",
    format: "svg",
    options: baseOptions,
    items: makeItems(1)
  });

  assert.deepEqual(messages.at(-1), { id: "zip-fail", error: "zip exploded" });
  assert.equal(
    messages.some((message) => "done" in message),
    false
  );
});

test("empty job completes with an empty ZIP and no progress", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const messages = await runJob(worker, { id: "empty", format: "svg", options: baseOptions, items: [] });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].done, true);
  assert.equal(messages[0].failed, 0);
  assert.deepEqual(Object.keys((await openZip(messages[0].blob)).files), []);
});

test("worker SVG files decode to the exact row payloads", async () => {
  const worker = await loadWorker({ withOffscreenCanvas: false });
  const payloads = ["https://example.com/svg?x=1", "Привет, SVG ✓", "987654321"];
  const messages = await runJob(worker, {
    id: "svg-decode",
    format: "svg",
    options: { ...baseOptions, errorCorrection: "H" },
    items: payloads.map((payload, position) => ({
      index: position + 1,
      type: "text",
      payload,
      slug: `s${position + 1}`
    }))
  });

  const done = messages.at(-1);
  assert.equal(done.failed, 0, JSON.stringify(messages));
  const zip = await openZip(done.blob);
  for (const [position, payload] of payloads.entries()) {
    const svg = await zip.file(`000${position + 1}_text_s${position + 1}.svg`).async("string");
    assert.equal(rasterizeSvg(svg), payload);
  }
});

const failingQrcode = (thrown) => ({
  toCanvas: () => Promise.reject(thrown),
  toString: () => Promise.reject(thrown)
});

const rowErrorCases = [
  ["foreign-realm Error keeps its message", () => foreignError("чужой realm"), "чужой realm"],
  ["plain object with string message keeps it", () => ({ message: "объект" }), "объект"],
  ["string rejection falls back", () => "just a string", "неизвестная ошибка"],
  ["null rejection falls back", () => null, "неизвестная ошибка"],
  ["non-string message falls back", () => ({ message: 42 }), "неизвестная ошибка"]
];

for (const format of ["png", "svg"]) {
  for (const [title, makeThrown, expected] of rowErrorCases) {
    test(`per-row error (${format}): ${title}`, async () => {
      const worker = await loadWorker({ qrcodeModule: failingQrcode(makeThrown()) });
      const messages = await runJob(worker, {
        id: `row-error-${format}`,
        format,
        options: baseOptions,
        items: makeItems(1)
      });

      const done = messages.at(-1);
      assert.equal(done.done, true, JSON.stringify(messages));
      assert.equal(done.failed, 1);
      const zip = await openZip(done.blob);
      assert.equal(await zip.file("errors.txt").async("string"), `0001_text_row-1.${format}: ${expected}`);
    });
  }
}

const fatalErrorCases = [
  ["foreign-realm Error keeps its message", () => foreignError("zip чужой realm"), "zip чужой realm"],
  ["string rejection falls back", () => "boom", "Ошибка генерации"],
  ["undefined rejection falls back", () => undefined, "Ошибка генерации"],
  ["non-string message falls back", () => ({ message: { nested: true } }), "Ошибка генерации"]
];

for (const [title, makeThrown, expected] of fatalErrorCases) {
  test(`fatal error: ${title}`, async () => {
    class FailingZip extends JSZip {
      generateAsync() {
        return Promise.reject(makeThrown());
      }
    }
    const worker = await loadWorker({ withOffscreenCanvas: false, zipFactory: FailingZip });
    const messages = await runJob(worker, {
      id: "fatal-case",
      format: "svg",
      options: baseOptions,
      items: makeItems(1)
    });

    assert.deepEqual(messages.at(-1), { id: "fatal-case", error: expected });
  });
}

test("fatal error: OffscreenCanvas that is not a constructor function is rejected", async () => {
  const worker = await loadWorker({ offscreenCanvas: {} });
  const messages = await runJob(worker, {
    id: "bad-canvas",
    format: "png",
    options: baseOptions,
    items: makeItems(1)
  });

  assert.equal(messages.length, 1);
  assert.match(messages[0].error, /^PNG недоступен: .*OffscreenCanvas.*SVG/);
});

test("SVG jobs never touch OffscreenCanvas", async () => {
  let constructed = 0;
  class CountingCanvas extends FakeOffscreenCanvas {
    constructor(width, height) {
      super(width, height);
      constructed += 1;
    }
  }
  const worker = await loadWorker({ offscreenCanvas: CountingCanvas });
  const messages = await runJob(worker, { id: "svg-no-canvas", format: "svg", options: baseOptions, items: makeItems(2) });

  assert.equal(messages.at(-1).done, true);
  assert.equal(constructed, 0);
});
