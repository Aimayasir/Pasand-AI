import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'data', 'travel_destinations.json');
const OUT_DIR = path.join(ROOT, 'public', 'images', 'travel');

const USER_AGENT = 'PasandAI-TravelFetcher/1.0 (contact: dev@pasand.ai)';
const DELAY_MS = 350;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resizeImageOnWindows(tempPath, destPath) {
  if (process.platform !== 'win32') {
    fs.copyFileSync(tempPath, destPath);
    return;
  }
  const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${tempPath.replace(/'/g, "''")}')
try {
  $maxW = 1200
  if ($src.Width -gt $maxW) {
    $newW = $maxW
    $newH = [int]([Math]::Round($src.Height * ($maxW / $src.Width)))
  } else {
    $newW = $src.Width
    $newH = $src.Height
  }
  $bmp = New-Object System.Drawing.Bitmap($newW, $newH)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($src, 0, 0, $newW, $newH)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
  $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, 82L)
  $bmp.Save('${destPath.replace(/'/g, "''")}', $codec, $encParams)
  $g.Dispose()
  $bmp.Dispose()
} finally {
  $src.Dispose()
}
`;
  execFileSync('powershell', ['-NoProfile', '-Command', psScript], { stdio: 'ignore' });
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchCommonsMetadata(imageUrl) {
  try {
    const clean = String(imageUrl || '').split('?')[0];
    const parts = clean.split('/');
    let fileName = decodeURIComponent(parts[parts.length - 1] || '');
    // Handle thumb URLs like .../thumb/a/ab/File.jpg/1200px-File.jpg
    if (clean.includes('/thumb/') && parts.length >= 2) {
      fileName = decodeURIComponent(parts[parts.length - 2] || fileName);
    }
    if (!fileName) return { credit: 'Wikimedia Commons', license: 'CC BY-SA', sourceUrl: imageUrl };

    const titleParam = encodeURIComponent(`File:${fileName}`);
    const apiUrl = `https://commons.wikimedia.org/w/api.php?action=query&titles=${titleParam}&prop=imageinfo&iiprop=extmetadata|url&format=json`;
    const data = await fetchJson(apiUrl);
    const pages = data?.query?.pages || {};
    const firstPage = Object.values(pages)[0];
    const info = firstPage?.imageinfo?.[0];
    const meta = info?.extmetadata || {};

    const credit = stripHtml(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons').slice(0, 100);
    const license = stripHtml(meta.LicenseShortName?.value || 'CC BY-SA').slice(0, 40);
    const sourceUrl = info?.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName)}`;
    return { credit: credit || 'Wikimedia Commons', license: license || 'CC BY-SA', sourceUrl };
  } catch {
    return { credit: 'Wikimedia Commons', license: 'CC BY-SA', sourceUrl: imageUrl };
  }
}

async function downloadAndResize(imageUrl, destPath) {
  const res = await fetch(imageUrl, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Image download HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tempPath = `${destPath}.tmp`;
  fs.writeFileSync(tempPath, buf);
  try {
    resizeImageOnWindows(tempPath, destPath);
  } catch {
    // Fallback if System.Drawing fails on WebP/SVG
    fs.copyFileSync(tempPath, destPath);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const destinations = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const missing = [];

  for (let i = 0; i < destinations.length; i += 1) {
    const dest = destinations[i];
    const destFile = `/images/travel/${dest.id}.jpg`;
    const absPath = path.join(ROOT, 'public', 'images', 'travel', `${dest.id}.jpg`);

    // Skip if already downloaded and metadata populated
    if (fs.existsSync(absPath) && dest.imageFile === destFile && dest.imageCredit) {
      console.log(`[${i + 1}/${destinations.length}] Cached: ${dest.name}`);
      continue;
    }

    try {
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(dest.wikipediaTitle)}`;
      const summary = await fetchJson(summaryUrl);
      const imgUrl = summary?.originalimage?.source || summary?.thumbnail?.source || '';
      if (!imgUrl || imgUrl.endsWith('.svg')) {
        console.warn(`[${i + 1}/${destinations.length}] NO IMAGE: ${dest.name} (${dest.wikipediaTitle})`);
        missing.push(dest.id);
        await sleep(DELAY_MS);
        continue;
      }

      await downloadAndResize(imgUrl, absPath);
      const meta = await fetchCommonsMetadata(summary?.originalimage?.source || imgUrl);

      dest.imageFile = destFile;
      dest.imageCredit = meta.credit;
      dest.imageLicense = meta.license;
      dest.imageSourceUrl = meta.sourceUrl;

      console.log(`[${i + 1}/${destinations.length}] Saved ${dest.id}.jpg (${meta.credit} / ${meta.license})`);
    } catch (err) {
      console.warn(`[${i + 1}/${destinations.length}] FAILED ${dest.name}: ${err.message}`);
      missing.push(dest.id);
    }

    await sleep(DELAY_MS);
  }

  fs.writeFileSync(DATA_PATH, JSON.stringify(destinations, null, 2) + '\n');
  console.log(`\nDone! Updated ${DATA_PATH}.`);
  if (missing.length > 0) {
    console.log(`Destinations with no image (${missing.length}): ${missing.join(', ')}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
