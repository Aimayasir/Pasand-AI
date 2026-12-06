import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, loadServerEnv, sleep } from './image-utils.js';

loadServerEnv();

const recipesPath = path.join(ROOT_DIR, 'data', 'recipes.enriched.json');
const videosPath = path.join(ROOT_DIR, 'data', 'recipe_videos.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'recipe_video_candidates.json');
const preferredPath = path.join(ROOT_DIR, 'data', 'preferred_channels.json');

export function parseIso8601Duration(iso = '') {
  const m = String(iso).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return null;
  const hrs = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  return hrs * 3600 + mins * 60 + secs;
}

function parseArgs(argv = []) {
  let limit = 20;
  let offset = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--limit' && argv[i + 1]) limit = Math.max(1, Number(argv[i + 1]) || 20);
    if (argv[i] === '--offset' && argv[i + 1]) offset = Math.max(0, Number(argv[i + 1]) || 0);
  }
  return { limit, offset };
}

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    console.log('YOUTUBE_API_KEY is not set in server/.env. Skipping YouTube fetch gracefully.');
    console.log('Add YOUTUBE_API_KEY=your_key to server/.env and re-run `npm run fetch:recipe-videos`.');
    return;
  }

  const { limit, offset } = parseArgs(process.argv.slice(2));
  const recipes = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));
  const videosMap = fs.existsSync(videosPath) ? JSON.parse(fs.readFileSync(videosPath, 'utf8')) : {};
  const candidatesMap = fs.existsSync(candidatesPath)
    ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
    : {};

  let preferredNames = [];
  let preferredIds = [];
  if (fs.existsSync(preferredPath)) {
    const prefRaw = JSON.parse(fs.readFileSync(preferredPath, 'utf8'));
    for (const ch of prefRaw?.channels || []) {
      if (ch.name) preferredNames.push(ch.name.toLowerCase());
      if (ch.channelId) preferredIds.push(ch.channelId);
    }
  }

  const slice = recipes.slice(offset, offset + limit);
  console.log(`Processing batch: offset=${offset}, limit=${limit} (${slice.length} recipe(s))`);

  let processed = 0;
  for (let i = 0; i < slice.length; i++) {
    const recipe = slice[i];
    const currentIndex = offset + i;
    if (videosMap[recipe.id]?.status === 'approved' && videosMap[recipe.id]?.videoId) {
      continue;
    }
    if (candidatesMap[recipe.id]?.candidates?.length > 0) {
      continue;
    }

    const q = `${recipe.recipe_name} recipe`;
    const searchUrl =
      'https://www.googleapis.com/youtube/v3/search' +
      `?part=snippet&type=video&videoEmbeddable=true&regionCode=PK&relevanceLanguage=en&maxResults=8` +
      `&q=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;

    const sRes = await fetch(searchUrl);
    if (sRes.status === 403 || sRes.status === 429) {
      console.warn(`YouTube API quota exhausted (${sRes.status}). Stopping cleanly.`);
      console.warn(`Resume later with: npm run fetch:recipe-videos -- --offset ${currentIndex} --limit ${limit}`);
      break;
    }
    if (!sRes.ok) {
      console.warn(`[${currentIndex}] ${recipe.id}: search failed (${sRes.status})`);
      continue;
    }

    const sData = await sRes.json();
    const items = sData?.items || [];
    const videoIds = items.map((it) => it.id?.videoId).filter(Boolean);

    let detailsById = new Map();
    if (videoIds.length > 0) {
      const detailsUrl =
        'https://www.googleapis.com/youtube/v3/videos' +
        `?part=contentDetails,status&id=${encodeURIComponent(videoIds.join(','))}&key=${encodeURIComponent(apiKey)}`;
      const dRes = await fetch(detailsUrl);
      if (dRes.ok) {
        const dData = await dRes.json();
        for (const d of dData?.items || []) {
          detailsById.set(d.id, d);
        }
      }
    }

    const ranked = items
      .map((it) => {
        const vid = it.id?.videoId;
        const det = detailsById.get(vid);
        if (det && det.status && det.status.embeddable === false) return null;
        const channelTitle = it.snippet?.channelTitle || '';
        const channelId = it.snippet?.channelId || '';
        const isPreferred =
          preferredIds.includes(channelId) ||
          preferredNames.some((n) => channelTitle.toLowerCase().includes(n));

        return {
          videoId: vid,
          videoTitle: it.snippet?.title || '',
          channelName: channelTitle,
          channelId,
          thumbnailUrl: it.snippet?.thumbnails?.medium?.url || it.snippet?.thumbnails?.default?.url || '',
          durationSeconds: parseIso8601Duration(det?.contentDetails?.duration || ''),
          publishedAt: it.snippet?.publishedAt || null,
          preferred: isPreferred,
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(b.preferred) - Number(a.preferred))
      .slice(0, 3);

    candidatesMap[recipe.id] = {
      id: recipe.id,
      name: recipe.recipe_name,
      candidates: ranked,
    };
    processed++;
    console.log(`[${currentIndex + 1}/${recipes.length}] ${recipe.id}: ${ranked.length} candidate(s)`);
    await sleep(250);
  }

  fs.writeFileSync(candidatesPath, JSON.stringify(candidatesMap, null, 2) + '\n');
  console.log(`Saved candidates for ${Object.keys(candidatesMap).length} recipes (${processed} newly fetched).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT_DIR, 'scripts/fetch-recipe-videos.js')) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
