import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, loadServerEnv } from './image-utils.js';

loadServerEnv();

const videosPath = path.join(ROOT_DIR, 'data', 'recipe_videos.json');

async function main() {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    console.log('YOUTUBE_API_KEY is not set in server/.env. Skipping video health check.');
    return;
  }

  const videosMap = JSON.parse(fs.readFileSync(videosPath, 'utf8'));
  const approvedEntries = Object.entries(videosMap).filter(
    ([, v]) => v.status === 'approved' && v.videoId
  );

  if (approvedEntries.length === 0) {
    console.log('No approved recipe videos to check.');
    return;
  }

  let flagged = 0;
  for (let i = 0; i < approvedEntries.length; i += 50) {
    const batch = approvedEntries.slice(i, i + 50);
    const ids = batch.map(([, v]) => v.videoId).join(',');
    const url =
      'https://www.googleapis.com/youtube/v3/videos' +
      `?part=status&id=${encodeURIComponent(ids)}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`YouTube videos.list failed (${res.status}). Stopping check.`);
      break;
    }
    const data = await res.json();
    const validById = new Map((data?.items || []).map((it) => [it.id, it]));

    for (const [recipeId, meta] of batch) {
      const item = validById.get(meta.videoId);
      const embeddable = item?.status?.embeddable !== false;
      const available = Boolean(item) && item?.status?.privacyStatus !== 'private';
      if (!available || !embeddable) {
        videosMap[recipeId].status = 'needs_review';
        flagged++;
      }
      videosMap[recipeId].checkedAt = new Date().toISOString();
    }
  }

  fs.writeFileSync(videosPath, JSON.stringify(videosMap, null, 2) + '\n');
  console.log(`Checked ${approvedEntries.length} approved video(s); ${flagged} marked needs_review.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
