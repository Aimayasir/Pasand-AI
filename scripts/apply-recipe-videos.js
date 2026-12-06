import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from './image-utils.js';

const videosPath = path.join(ROOT_DIR, 'data', 'recipe_videos.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'recipe_video_candidates.json');
const choicesPath = path.join(ROOT_DIR, 'data', 'recipe_video_choices.json');

const videosMap = JSON.parse(fs.readFileSync(videosPath, 'utf8'));
const candidatesMap = fs.existsSync(candidatesPath)
  ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
  : {};
const choices = fs.existsSync(choicesPath)
  ? JSON.parse(fs.readFileSync(choicesPath, 'utf8'))
  : {};

let approved = 0;
let rejected = 0;

for (const [id, choice] of Object.entries(choices)) {
  if (!videosMap[id]) continue;
  if (choice?.choiceIndex === 'none' || choice?.choiceIndex === null) {
    videosMap[id] = {
      ...videosMap[id],
      videoId: null,
      videoTitle: null,
      channelName: null,
      durationSeconds: null,
      publishedAt: null,
      status: 'rejected',
      checkedAt: new Date().toISOString(),
    };
    rejected++;
    continue;
  }

  const cand = candidatesMap[id]?.candidates?.[Number(choice.choiceIndex)];
  if (!cand?.videoId) continue;

  videosMap[id] = {
    ...videosMap[id],
    videoId: cand.videoId,
    videoTitle: cand.videoTitle || null,
    channelName: cand.channelName || null,
    durationSeconds: cand.durationSeconds ?? null,
    publishedAt: cand.publishedAt || null,
    status: 'approved',
    checkedAt: new Date().toISOString(),
  };
  approved++;
}

fs.writeFileSync(videosPath, JSON.stringify(videosMap, null, 2) + '\n');
console.log(`Applied recipe video choices: ${approved} approved, ${rejected} marked rejected.`);
