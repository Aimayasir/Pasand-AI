import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT_DIR,
  loadServerEnv,
  sleep,
  extractKeywords,
  findCandidatesForQuery,
} from './image-utils.js';

loadServerEnv();

const catalogPath = path.join(ROOT_DIR, 'data', 'fashion_catalog.json');
const candidatesPath = path.join(ROOT_DIR, 'data', 'fashion_image_candidates.json');

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const existing = fs.existsSync(candidatesPath)
  ? JSON.parse(fs.readFileSync(candidatesPath, 'utf8'))
  : {};

const output = {};
let withCandidates = 0;

for (let i = 0; i < catalog.length; i++) {
  const item = catalog[i];
  const prev = existing[item.id];
  if (prev?.candidates?.length) {
    output[item.id] = prev;
    withCandidates++;
    continue;
  }

  const keywords = extractKeywords(`${item.name} ${item.tags?.slice(0, 2).join(' ') || ''}`);
  const query = `${item.name} Pakistani fashion`;
  const candidates = await findCandidatesForQuery(query, keywords, 3, item.name);

  output[item.id] = {
    id: item.id,
    name: item.name,
    category: item.category,
    gender: item.gender,
    candidates,
  };

  if (candidates.length > 0) withCandidates++;
  console.log(
    `[${i + 1}/${catalog.length}] ${item.id}: ${candidates.length} candidate(s)`
  );
  await sleep(350);
}

fs.writeFileSync(candidatesPath, JSON.stringify(output, null, 2) + '\n');
console.log(
  `Saved ${Object.keys(output).length} fashion candidate entries (${withCandidates} with >=1 candidate) to data/fashion_image_candidates.json`
);
