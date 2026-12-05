import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'data', 'travel_destinations.json');

export function validateTravelDataset({ checkFilesOnDisk = true } = {}) {
  if (!fs.existsSync(DATA_PATH)) {
    throw new Error(`Dataset not found: ${DATA_PATH}`);
  }
  const list = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  if (!Array.isArray(list) || list.length < 50) {
    throw new Error(`Expected at least 50 destinations, found ${Array.isArray(list) ? list.length : 0}`);
  }

  const seenIds = new Set();
  const missingImages = [];

  for (const d of list) {
    if (!d.id || typeof d.id !== 'string') throw new Error(`Missing id on entry: ${JSON.stringify(d)}`);
    if (seenIds.has(d.id)) throw new Error(`Duplicate destination id: ${d.id}`);
    seenIds.add(d.id);

    if (!d.name || !d.province || !d.wikipediaTitle) {
      throw new Error(`Missing required metadata on ${d.id}`);
    }
    if (typeof d.latitude !== 'number' || typeof d.longitude !== 'number') {
      throw new Error(`Invalid coordinates on ${d.id}`);
    }

    if (checkFilesOnDisk && d.imageFile) {
      const rel = d.imageFile.replace(/^\/+/, '');
      const abs = path.join(ROOT, 'public', rel);
      if (!fs.existsSync(abs)) {
        missingImages.push(d.id);
      }
    }
  }

  if (checkFilesOnDisk && missingImages.length > 0) {
    throw new Error(`Missing image files on disk for: ${missingImages.join(', ')}`);
  }

  const unpopulated = list.filter((d) => !d.imageFile).map((d) => d.id);
  return { count: list.length, missingImages, unpopulated };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const res = validateTravelDataset({ checkFilesOnDisk: true });
  console.log(`✓ Validated ${res.count} Pakistani travel destinations (all populated imageFile paths exist on disk).`);
  if (res.unpopulated.length > 0) {
    console.log(`ℹ Destinations needing manual photo review (${res.unpopulated.length}): ${res.unpopulated.join(', ')}`);
  }
}
