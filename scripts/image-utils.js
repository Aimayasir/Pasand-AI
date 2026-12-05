import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export const USER_AGENT =
  'PasandAI-ImageFetcher/1.0 (https://pasand.ai; contact@pasand.ai)';

const STOP_WORDS = new Set([
  'and', 'the', 'with', 'for', 'style', 'pakistani', 'traditional', 'classic',
  'homemade', 'special', 'easy', 'quick', 'best', 'authentic', 'piece', 'set',
  'suit', 'men', 'women', 'unisex', 'pure', 'hand', 'crafted', 'handcrafted',
]);

export function loadServerEnv() {
  const envPath = path.join(ROOT_DIR, 'server', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stripHtml(str = '') {
  return String(str)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractKeywords(name = '') {
  const words = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

export function matchesKeywords(text = '', keywords = []) {
  if (!keywords.length) return true;
  const hay = String(text).toLowerCase();
  return keywords.some((kw) => hay.includes(kw));
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, ...headers },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

export async function searchCommonsCandidates(query, keywords, maxNeeded = 3) {
  const searchUrl =
    'https://commons.wikimedia.org/w/api.php?action=query&list=search' +
    `&srsearch=${encodeURIComponent(query)}` +
    '&srnamespace=6&srlimit=10&format=json';

  const data = await fetchJson(searchUrl);
  const hits = data?.query?.search || [];
  if (!hits.length) return [];

  const titles = hits.map((h) => h.title).join('|');
  const infoUrl =
    'https://commons.wikimedia.org/w/api.php?action=query' +
    `&titles=${encodeURIComponent(titles)}` +
    '&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=640&format=json';

  await sleep(250);
  const infoData = await fetchJson(infoUrl);
  const pages = Object.values(infoData?.query?.pages || {});
  const results = [];

  for (const page of pages) {
    if (results.length >= maxNeeded) break;
    const ii = page?.imageinfo?.[0];
    if (!ii?.url) continue;
    const mime = (ii.mime || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;

    const title = page.title?.replace(/^File:/i, '') || '';
    const desc = stripHtml(ii.extmetadata?.ImageDescription?.value || '');
    const combined = `${title} ${desc}`;
    if (!matchesKeywords(combined, keywords)) continue;

    const artist = stripHtml(ii.extmetadata?.Artist?.value || 'Wikimedia Commons contributor');
    const license = stripHtml(
      ii.extmetadata?.LicenseShortName?.value ||
        ii.extmetadata?.UsageTerms?.value ||
        'CC / Free License'
    );

    results.push({
      source: 'commons',
      title,
      url: ii.url,
      thumbUrl: ii.thumburl || ii.url,
      credit: artist || 'Wikimedia Commons contributor',
      license: license || 'CC / Free License',
      sourceUrl: ii.descriptionurl || ii.url,
    });
  }
  return results;
}

export async function searchPexelsCandidates(query, keywords, maxNeeded = 3) {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=8`;
  const data = await fetchJson(url, { Authorization: apiKey });
  const results = [];
  for (const photo of data?.photos || []) {
    if (results.length >= maxNeeded) break;
    if (!matchesKeywords(photo.alt || '', keywords)) continue;
    results.push({
      source: 'pexels',
      title: photo.alt || query,
      url: photo.src?.large2x || photo.src?.large || photo.src?.original,
      thumbUrl: photo.src?.medium || photo.src?.small,
      credit: photo.photographer || 'Pexels Photographer',
      license: 'Pexels License',
      sourceUrl: photo.url || 'https://www.pexels.com',
    });
  }
  return results;
}

export async function searchUnsplashCandidates(query, keywords, maxNeeded = 3) {
  const accessKey = process.env.UNSPLASH_ACCESS_KEY;
  if (!accessKey) return [];
  const url =
    `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}` +
    '&per_page=8';
  const data = await fetchJson(url, {
    Authorization: `Client-ID ${accessKey}`,
  });
  const results = [];
  for (const photo of data?.results || []) {
    if (results.length >= maxNeeded) break;
    const alt = `${photo.alt_description || ''} ${photo.description || ''}`;
    if (!matchesKeywords(alt, keywords)) continue;
    results.push({
      source: 'unsplash',
      title: photo.alt_description || photo.description || query,
      url: photo.urls?.regular || photo.urls?.full,
      thumbUrl: photo.urls?.small || photo.urls?.thumb,
      credit: photo.user?.name || 'Unsplash Photographer',
      license: 'Unsplash License',
      sourceUrl: photo.links?.html || 'https://unsplash.com',
    });
  }
  return results;
}

export async function findCandidatesForQuery(query, keywords, maxTotal = 3, fallbackQuery = '') {
  const collected = [];
  try {
    const commons = await searchCommonsCandidates(query, keywords, maxTotal);
    collected.push(...commons);
  } catch {
    // Continue to next source
  }

  if (collected.length === 0 && fallbackQuery && fallbackQuery !== query) {
    await sleep(250);
    try {
      const commonsFallback = await searchCommonsCandidates(fallbackQuery, keywords, maxTotal);
      collected.push(...commonsFallback);
    } catch {
      // Continue
    }
  }

  if (collected.length < maxTotal && process.env.PEXELS_API_KEY) {
    await sleep(300);
    try {
      const pexels = await searchPexelsCandidates(
        query,
        keywords,
        maxTotal - collected.length
      );
      collected.push(...pexels);
    } catch {
      // Continue to next source
    }
  }

  if (collected.length < maxTotal && process.env.UNSPLASH_ACCESS_KEY) {
    await sleep(300);
    try {
      const unsplash = await searchUnsplashCandidates(
        query,
        keywords,
        maxTotal - collected.length
      );
      collected.push(...unsplash);
    } catch {
      // Ignore
    }
  }

  return collected.slice(0, maxTotal);
}

export async function downloadAndResizeJpg(imageUrl, destPath, maxWidth = 800) {
  const res = await fetch(imageUrl, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}) for ${imageUrl}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp`;
  fs.writeFileSync(tmpPath, buf);

  const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${tmpPath.replace(/'/g, "''")}')
try {
  $w = $src.Width
  $h = $src.Height
  if ($w -gt ${maxWidth}) {
    $newW = ${maxWidth}
    $newH = [int][Math]::Round(($h * ${maxWidth}) / $w)
  } else {
    $newW = $w
    $newH = $h
  }
  $bmp = New-Object System.Drawing.Bitmap($newW, $newH)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.DrawImage($src, 0, 0, $newW, $newH)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]84)
  $bmp.Save('${destPath.replace(/'/g, "''")}', $codec, $encParams)
  $g.Dispose()
  $bmp.Dispose()
} finally {
  $src.Dispose()
}
`;

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
      stdio: 'pipe',
    });
  } finally {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
  }
}
