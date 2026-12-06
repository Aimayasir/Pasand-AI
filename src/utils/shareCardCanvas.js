const URDU_REGEX = /[\u0600-\u06FF]/;

function wrapCanvasText(ctx, text, maxWidth, maxLines = 4) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function loadImageElement(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates a branded Pasand AI PNG Blob via the browser Canvas API.
 * Sizes: 'square' (1080x1080) or 'story' (1080x1920).
 */
export async function generateShareCardPng({
  title,
  category = 'recipes',
  facts = [],
  imageUrl = null,
  imageCredit = null,
  imageLicense = null,
  shareUrl = 'https://pasand.ai',
  size = 'square',
}) {
  const width = 1080;
  const height = size === 'story' ? 1920 : 1080;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  if (category === 'fashion') {
    grad.addColorStop(0, '#4C1D95');
    grad.addColorStop(1, '#7C3AED');
  } else if (category === 'travel') {
    grad.addColorStop(0, '#042F2E');
    grad.addColorStop(1, '#0F766E');
  } else {
    grad.addColorStop(0, '#095A41');
    grad.addColorStop(1, '#0B6E4F');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative saffron glow
  ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.beginPath();
  ctx.arc(width - 140, 180, 260, 0, Math.PI * 2);
  ctx.fill();

  // Header brand badge
  ctx.fillStyle = '#F59E0B';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('✦ PASAND AI', 72, 92);

  ctx.fillStyle = '#FEF3C7';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Aap ki pasand, AI ki samajh.', 72, 130);

  // Optional verified photo hero (e.g., Travel)
  let contentY = 190;
  const photo = await loadImageElement(imageUrl);
  if (photo) {
    const heroH = size === 'story' ? 680 : 380;
    const heroW = width - 144;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(72, contentY, heroW, heroH, 32);
    ctx.clip();
    const scale = Math.max(heroW / photo.width, heroH / photo.height);
    const dw = photo.width * scale;
    const dh = photo.height * scale;
    ctx.drawImage(photo, 72 + (heroW - dw) / 2, contentY + (heroH - dh) / 2, dw, dh);
    ctx.restore();

    if (imageCredit || imageLicense) {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '500 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        `Photo: ${imageCredit || 'Contributor'} / ${imageLicense || 'Curated'}`,
        76,
        contentY + heroH + 34
      );
      contentY += heroH + 74;
    } else {
      contentY += heroH + 44;
    }
  } else {
    contentY += size === 'story' ? 140 : 40;
  }

  // Category pill
  const catLabel =
    category === 'fashion' ? 'PAKISTANI FASHION' : category === 'travel' ? 'PAKISTAN TRAVEL' : 'PAKISTANI RECIPE';
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.roundRect(72, contentY, 320, 48, 24);
  ctx.fill();
  ctx.fillStyle = '#ecfdf5';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(catLabel, 96, contentY + 32);
  contentY += 96;

  // Title (RTL + Noto Nastaliq Urdu when Urdu script is present)
  const isUrdu = URDU_REGEX.test(title || '');
  ctx.fillStyle = '#ffffff';
  ctx.font = isUrdu
    ? '700 58px "Noto Nastaliq Urdu", serif'
    : '800 62px system-ui, -apple-system, sans-serif';
  if (isUrdu) {
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
  }
  const titleLines = wrapCanvasText(ctx, title || 'Pasand AI Pick', width - 144, 3);
  for (const line of titleLines) {
    ctx.fillText(line, isUrdu ? width - 72 : 72, contentY);
    contentY += isUrdu ? 86 : 78;
  }
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';

  // 3 Key Facts Pills
  contentY += 28;
  for (const fact of (facts || []).slice(0, 3)) {
    const label = String(fact || '').trim();
    if (!label) continue;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(72, contentY, width - 144, 74, 22);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(`•  ${label}`, 102, contentY + 48);
    contentY += 94;
  }

  // Footer Link
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(String(shareUrl || 'https://pasand.ai').slice(0, 72), 72, height - 64);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
