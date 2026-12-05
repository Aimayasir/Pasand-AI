import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  downloadAndResizeJpg,
  sleep,
} from './image-utils.js';

const imagesDir = path.join(ROOT_DIR, 'public', 'images', 'fashion');
const catalogPath = path.join(ROOT_DIR, 'data', 'fashion_catalog.json');
const choicesPath = path.join(ROOT_DIR, 'data', 'fashion_image_choices.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'fashion_image_candidates.json');

fs.mkdirSync(imagesDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const candidatesMap = fs.existsSync(candidatesPath)
  ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
  : {};
const choices = fs.existsSync(choicesPath)
  ? JSON.parse(fs.readFileSync(choicesPath, 'utf8'))
  : {};

let downloaded = 0;
let userPhotos = 0;
let skipped = 0;

for (const item of catalog) {
  const id = item.id;
  const choice = choices[id];

  // Support either single choiceIndex or array choiceIndices (up to 3 images per fashion item)
  const indices = Array.isArray(choice?.choiceIndices)
    ? choice.choiceIndices
    : choice && choice.choiceIndex !== null && choice.choiceIndex !== 'none'
      ? [choice.choiceIndex]
      : [];

  if (indices.length > 0) {
    const images = [];
    for (let k = 0; k < Math.min(3, indices.length); k++) {
      const candidate = candidatesMap[id]?.candidates?.[Number(indices[k])];
      if (!candidate?.url) continue;
      const suffix = k === 0 ? '' : `-${k + 1}`;
      const destFile = `${id}${suffix}.jpg`;
      const destPath = path.join(imagesDir, destFile);
      try {
        await downloadAndResizeJpg(candidate.url, destPath, 800);
        images.push({
          imageFile: `/images/fashion/${destFile}`,
          imageSource: candidate.source,
          imageCredit: candidate.credit,
          imageLicense: candidate.license,
          imageSourceUrl: candidate.sourceUrl,
        });
        await sleep(250);
      } catch (err) {
        console.warn(`Failed downloading ${id} #${k + 1}: ${err.message}`);
      }
    }
    if (images.length > 0) {
      item.images = images;
      item.imageStatus = 'approved';
      downloaded++;
      console.log(`Approved & downloaded ${id} (${images.length} photo(s))`);
      continue;
    }
  }

  // Support user-dropped local photos (public/images/fashion/<id>.jpg)
  const localExts = ['.jpg', '.jpeg', '.webp', '.png'];
  const localMatch = localExts.find((ext) =>
    fs.existsSync(path.join(imagesDir, `${id}${ext}`))
  );
  if (localMatch && item.imageStatus !== 'approved') {
    item.images = [
      {
        imageFile: `/images/fashion/${id}${localMatch}`,
        imageSource: 'user_photo',
        imageCredit: 'Pasand AI Curated Photo',
        imageLicense: 'User / Local Asset',
        imageSourceUrl: null,
      },
    ];
    item.imageStatus = 'approved';
    userPhotos++;
    continue;
  }

  if (item.imageStatus !== 'approved') {
    skipped++;
  }
}

fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(
  `Done: ${downloaded} fashion items downloaded from choices, ${userPhotos} local/user photos approved, ${skipped} still unapproved.`
);
