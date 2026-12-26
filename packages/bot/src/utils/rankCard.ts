/**
 * Renders a user's leveling "rank card" as a PNG image.
 *
 * Discord can't show rich HTML, so the profile card (avatar, level, XP bar,
 * stats) is drawn onto a canvas and sent as an image attachment. `@napi-rs/canvas`
 * is a fast, native 2D canvas with the same API as the browser's.
 */
import { safeRequest } from '@arkenbot/shared/net';
import { createCanvas, loadImage } from '@napi-rs/canvas';

export interface RankCardOptions {
  username: string;
  avatarUrl: string;
  rank: number;
  level: number;
  xpInLevel: number;
  xpNeeded: number;
  totalXp: number;
  totalMessages: number;

  accentColor?: string;
  backgroundUrl?: string;
}

// Trace a rectangle with rounded corners onto the current path (canvas has no
// built-in rounded-rect), ready to fill or stroke. Used for the card panels.
function drawRoundRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>,
  x: number, y: number, w: number, h: number, r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Draw the full rank card and return it as PNG bytes ready to attach. */
export async function generateRankCard(options: RankCardOptions): Promise<Buffer> {
  const W = 900;
  const H = 280;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const accent = options.accentColor ?? '#5865f2';

  if (options.backgroundUrl) {
    try {
      const res = await safeRequest(options.backgroundUrl, { maxBytes: 8 * 1024 * 1024 });
      if (res.status >= 300) throw new Error(`Background responded ${res.status}`);
      const bg = await loadImage(res.body);
      ctx.drawImage(bg, 0, 0, W, H);

      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, W, H);
    } catch {
      ctx.fillStyle = '#1e1f2e';
      ctx.fillRect(0, 0, W, H);
    }
  } else {
    ctx.fillStyle = '#1e1f2e';
    ctx.fillRect(0, 0, W, H);
  }

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 4);

  const AV_SIZE = 180;
  const AV_X = 40;
  const AV_Y = (H - AV_SIZE) / 2;
  const AV_CX = AV_X + AV_SIZE / 2;
  const AV_CY = AV_Y + AV_SIZE / 2;
  const AV_R = AV_SIZE / 2;

  ctx.beginPath();
  ctx.arc(AV_CX, AV_CY, AV_R + 5, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(AV_CX, AV_CY, AV_R, 0, Math.PI * 2);
  ctx.clip();
  try {
    const avatar = await loadImage(options.avatarUrl + '?size=256');
    ctx.drawImage(avatar, AV_X, AV_Y, AV_SIZE, AV_SIZE);
  } catch {
    ctx.fillStyle = accent;
    ctx.fillRect(AV_X, AV_Y, AV_SIZE, AV_SIZE);
  }
  ctx.restore();

  const CX = AV_X + AV_SIZE + 45;
  const CW = W - CX - 30;

  ctx.fillStyle = '#72767d';
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('RANK', W - 30, 38);

  ctx.fillStyle = accent;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`#${options.rank}`, W - 30, 62);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  let name = options.username;
  while (ctx.measureText(name).width > CW - 150 && name.length > 1) {
    name = name.slice(0, -1);
  }
  if (name !== options.username) name += '…';
  ctx.fillText(name, CX, 90);

  ctx.fillStyle = accent;
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`LEVEL ${options.level}`, W - 30, 90);

  const BAR_X = CX;
  const BAR_Y = 115;
  const BAR_W = CW;
  const BAR_H = 26;
  const BAR_R = 13;
  const progress = options.xpNeeded > 0 ? Math.min(options.xpInLevel / options.xpNeeded, 1) : 0;

  ctx.fillStyle = 'rgba(44,47,63,0.8)';
  drawRoundRect(ctx, BAR_X, BAR_Y, BAR_W, BAR_H, BAR_R);
  ctx.fill();

  if (progress > 0.01) {
    const fillW = Math.max(BAR_W * progress, BAR_R * 2);
    ctx.fillStyle = accent;
    drawRoundRect(ctx, BAR_X, BAR_Y, fillW, BAR_H, BAR_R);
    ctx.fill();
  }

  ctx.fillStyle = '#8e9297';
  ctx.font = '15px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `${options.xpInLevel.toLocaleString()} / ${options.xpNeeded.toLocaleString()} XP`,
    BAR_X,
    BAR_Y + BAR_H + 22,
  );

  ctx.textAlign = 'right';
  ctx.fillText(
    `${options.totalXp.toLocaleString()} total · ${options.totalMessages.toLocaleString()} messages`,
    W - 30,
    BAR_Y + BAR_H + 22,
  );

  return canvas.toBuffer('image/png');
}
