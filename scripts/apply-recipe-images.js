import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  downloadAndResizeJpg,
  sleep,
} from './image-utils.js';

const imagesDir = path.join(ROOT_DIR, 'public', 'images', 'recipes');
const metaPath = path.join(ROOT_DIR, 'data', 'recipe_images.json');
const choicesPath = path.join(ROOT_DIR, 'data', 'recipe_image_choices.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'recipe_image_candidates.json');

fs.mkdirSync(imagesDir, { recursive: true });

const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
const candidatesMap = fs.existsSync(candidatesPath)
  ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
  : {};
const choices = fs.existsSync(choicesPath)
  ? JSON.parse(fs.readFileSync(choicesPath, 'utf8'))
  : {};

let downloaded = 0;
let userPhotos = 0;
let skipped = 0;

for (const [id, entry] of Object.entries(meta)) {
  // 1. Support user-dropped local photos (public/images/recipes/<id>.jpg or .webp or .png)
  const localExts = ['.jpg', '.jpeg', '.webp', '.png'];
  const localMatch = localExts.find((ext) =>
    fs.existsSync(path.join(imagesDir, `${id}${ext}`))
  );

  const choice = choices[id];
  if (choice && choice.choiceIndex !== null && choice.choiceIndex !== 'none') {
    const candidate = candidatesMap[id]?.candidates?.[Number(choice.choiceIndex)];
    if (candidate?.url) {
      const destFile = `${id}.jpg`;
      const destPath = path.join(imagesDir, destFile);
      try {
        await downloadAndResizeJpg(candidate.url, destPath, 800);
        meta[id] = {
          ...entry,
          imageFile: `/images/recipes/${destFile}`,
          imageSource: candidate.source,
          imageCredit: candidate.credit,
          imageLicense: candidate.license,
          imageSourceUrl: candidate.sourceUrl,
          imageStatus: 'approved',
        };
        downloaded++;
        console.log(`Approved & downloaded ${id} (${candidate.source})`);
        await sleep(250);
        continue;
      } catch (err) {
        console.warn(`Failed downloading ${id}: ${err.message}`);
      }
    }
  }

  if (localMatch && entry.imageStatus !== 'approved') {
    meta[id] = {
      ...entry,
      imageFile: `/images/recipes/${id}${localMatch}`,
      imageSource: entry.imageSource === 'ai_illustration' ? 'ai_illustration' : 'user_photo',
      imageCredit: entry.imageCredit || 'Pasand AI Curated Photo',
      imageLicense: entry.imageLicense || 'User / Local Asset',
      imageSourceUrl: entry.imageSourceUrl || null,
      imageStatus: 'approved',
    };
    userPhotos++;
    continue;
  }

  if (entry.imageStatus !== 'approved') {
    skipped++;
  }
}

fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
console.log(
  `Done: ${downloaded} downloaded from choices, ${userPhotos} local/user photos approved, ${skipped} still unapproved.`
);
