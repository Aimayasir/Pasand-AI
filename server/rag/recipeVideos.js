import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const RECIPE_VIDEOS_PATH = path.join(ROOT_DIR, 'data', 'recipe_videos.json');

let cachedVideos = null;

export function loadRecipeVideos(force = false) {
  if (cachedVideos && !force) return cachedVideos;
  if (!fs.existsSync(RECIPE_VIDEOS_PATH)) {
    cachedVideos = {};
    return cachedVideos;
  }
  cachedVideos = JSON.parse(fs.readFileSync(RECIPE_VIDEOS_PATH, 'utf8'));
  return cachedVideos;
}

/**
 * Returns verified YouTube video metadata ONLY if status === 'approved' and videoId is present.
 * Never returns AI-generated video IDs or URLs.
 */
export function getApprovedRecipeVideo(recipeId) {
  if (!recipeId) return null;
  const map = loadRecipeVideos();
  const entry = map[String(recipeId)];
  if (!entry || entry.status !== 'approved' || !entry.videoId) {
    return null;
  }
  return {
    videoId: String(entry.videoId),
    videoTitle: entry.videoTitle || null,
    channelName: entry.channelName || null,
    durationSeconds: entry.durationSeconds ?? null,
  };
}

/**
 * Strips any untrusted videoId/videoUrl/youtubeUrl fields from recommendations and attaches
 * verified video metadata from data/recipe_videos.json keyed by sourceRecipeId (or recipeId/id).
 */
export function attachVerifiedRecipeVideos(recommendations = []) {
  if (!Array.isArray(recommendations)) return [];
  return recommendations.map((rec) => {
    if (!rec || typeof rec !== 'object') return rec;
    const clean = { ...rec };
    delete clean.videoId;
    delete clean.videoUrl;
    delete clean.youtubeUrl;
    delete clean.video_url;
    delete clean.videoTitle;
    delete clean.channelName;

    const id = clean.sourceRecipeId || clean.recipeId || clean.id || null;
    const verified = getApprovedRecipeVideo(id);
    if (verified) {
      return {
        ...clean,
        ...verified,
      };
    }
    return {
      ...clean,
      videoId: null,
      videoTitle: null,
      channelName: null,
    };
  });
}
