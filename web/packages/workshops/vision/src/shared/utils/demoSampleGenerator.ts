/**
 * Zero-binary procedural demo sample generator (1200x800 PNG via Canvas 2D).
 * Includes transparent rounded outer corners, rich gradients, crisp typography,
 * geometric details, and color swatches to showcase compression, color retouch,
 * cropping, watermarking, and palette extraction within 3 seconds.
 */

export interface DemoSampleResult {
  fileName: string;
  mimeType: 'image/png';
  bytes: Uint8Array;
  width: number;
  height: number;
}

export const DEMO_SAMPLE_WIDTH = 1200;
export const DEMO_SAMPLE_HEIGHT = 800;
export const DEMO_SAMPLE_FILE_NAME = 'studio-demo-sample.png';

const FALLBACK_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const SWATCH_COLORS = ['#4f6bf6', '#06b6d4', '#10b981', '#facc15', '#f97316', '#ec4899'] as const;

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBackdropAndOrbs(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, '#0f172a');
  sky.addColorStop(0.42, '#1e2959');
  sky.addColorStop(0.78, '#4f46e5');
  sky.addColorStop(1, '#f97316');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const orbs: ReadonlyArray<[number, number, number, string]> = [
    [w * 0.22, h * 0.24, 340, 'rgba(56, 189, 248, 0.34)'],
    [w * 0.76, h * 0.28, 300, 'rgba(250, 204, 21, 0.32)'],
    [w * 0.64, h * 0.74, 360, 'rgba(236, 72, 153, 0.28)'],
  ];
  for (const [cx, cy, rad, color] of orbs) {
    const glow = ctx.createRadialGradient(cx, cy, 12, cx, cy, rad);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
}

function drawLayeredLandscape(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // Subtle technical grid for pixel-loupe & sharpening inspection
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 60; x < w; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 60; y < h; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Sun disc
  const sun = ctx.createLinearGradient(860, 120, 860, 320);
  sun.addColorStop(0, '#fef08a');
  sun.addColorStop(1, '#fb923c');
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(870, 220, 92, 0, Math.PI * 2);
  ctx.fill();

  // Layered horizon ridges
  const drawRidge = (peaks: ReadonlyArray<[number, number]>, top: string, bottom: string) => {
    const grad = ctx.createLinearGradient(0, h * 0.45, 0, h);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (const [px, py] of peaks) ctx.lineTo(px, py);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  };
  drawRidge([[0, 560], [260, 410], [520, 515], [820, 375], [1060, 470], [1200, 420]], 'rgba(99, 102, 241, 0.55)', 'rgba(30, 27, 75, 0.85)');
  drawRidge([[0, 650], [190, 540], [450, 620], [740, 490], [990, 590], [1200, 535]], 'rgba(15, 23, 42, 0.72)', 'rgba(15, 23, 42, 0.96)');
}

function drawCalibrationSwatches(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  SWATCH_COLORS.forEach((hex, idx) => {
    const sx = 120 + idx * 66;
    traceRoundedRect(ctx, sx, 356, 52, 48, 12);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  ctx.fillStyle = 'rgba(248, 250, 252, 0.24)';
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      ctx.beginPath();
      ctx.arc(w - 230 + col * 22, h - 140 + row * 22, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawEditorialOverlay(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  traceRoundedRect(ctx, 84, 96, 560, 344, 28);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();

  traceRoundedRect(ctx, 120, 134, 214, 34, 17);
  ctx.fillStyle = 'rgba(79, 107, 246, 0.88)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 15px Inter, system-ui, sans-serif';
  ctx.fillText('STUDIO DEMO · 1200×800', 138, 156);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 46px Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('图片处理大师', 120, 236);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
  ctx.font = '500 22px Inter, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('极致压缩 · 专业调色 · 精准裁剪 · 水印套壳', 120, 282);

  ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
  ctx.font = '500 15px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText('PNG-RGBA · ALPHA CORNERS · COLOR CALIBRATION', 120, 326);

  drawCalibrationSwatches(ctx, w, h);
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob && blob.size > 0) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  return null;
}

export async function generateDemoSampleImage(
  width = DEMO_SAMPLE_WIDTH,
  height = DEMO_SAMPLE_HEIGHT
): Promise<DemoSampleResult> {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      traceRoundedRect(ctx, 16, 16, width - 32, height - 32, 36);
      ctx.clip();
      drawBackdropAndOrbs(ctx, width, height);
      drawLayeredLandscape(ctx, width, height);
      drawEditorialOverlay(ctx, width, height);
      ctx.restore();

      // Subtle outer rim highlight along the rounded transparent border
      traceRoundedRect(ctx, 16, 16, width - 32, height - 32, 36);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const bytes = await canvasToPngBytes(canvas);
      if (bytes && bytes.byteLength > 0) {
        return {
          fileName: DEMO_SAMPLE_FILE_NAME,
          mimeType: 'image/png',
          bytes,
          width,
          height,
        };
      }
    }
  }

  return {
    fileName: DEMO_SAMPLE_FILE_NAME,
    mimeType: 'image/png',
    bytes: new Uint8Array(FALLBACK_PNG_BYTES),
    width: 1,
    height: 1,
  };
}
