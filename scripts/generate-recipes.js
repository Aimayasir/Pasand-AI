import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateText } from '../server/llm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RECIPES_PATH = path.join(ROOT, 'data', 'pakistani_recipes.json');
const OUT_DIR = path.join(ROOT, 'data', 'new_recipes');

dotenv.config({ path: path.join(ROOT, 'server', '.env') });
dotenv.config({ path: path.join(ROOT, '.env') });

function parseArgs(argv) {
  const opts = { category: 'Pakistani home cooking', count: 10, batchSize: 5 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--category' && argv[i + 1]) {
      opts.category = argv[++i];
    } else if (argv[i] === '--count' && argv[i + 1]) {
      opts.count = Math.max(1, Math.min(30, Number(argv[++i]) || 10));
    } else if (argv[i] === '--batch-size' && argv[i + 1]) {
      opts.batchSize = Math.max(1, Math.min(10, Number(argv[++i]) || 5));
    }
  }
  return opts;
}

function slug(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const { category, count, batchSize } = parseArgs(process.argv.slice(2));
  const existing = JSON.parse(fs.readFileSync(RECIPES_PATH, 'utf8'));
  const existingNames = existing.map((r) => r.recipe_name);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outFile = path.join(OUT_DIR, `${slug(category)}.json`);
  const collected = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : [];
  const seen = new Set([...existingNames, ...collected.map((r) => r.recipe_name)].map((n) => n.toLowerCase()));

  console.log(`Generating ${count} new Pakistani recipes for "${category}" in batches of ${batchSize}...`);
  console.log(`Output file: ${path.relative(ROOT, outFile)} (currently ${collected.length} drafts)`);

  let remaining = count;
  let batchNo = 0;

  while (remaining > 0) {
    const n = Math.min(batchSize, remaining);
    batchNo += 1;
    const system =
      'You are an expert Pakistani culinary curator. Return ONLY a JSON array of authentic Pakistani recipes matching the exact schema. Never repeat existing recipe names.';
    const user = `Generate ${n} NEW, authentic Pakistani recipes for category "${category}".
Rules:
- Each object MUST have: recipe_name, category, cuisine ("Pakistani"), servings (4), preparation_time (e.g. "15 minutes"), cooking_time (e.g. "25 minutes"), ingredients (array of { "name": string, "quantity": string }), instructions (non-empty array of clear steps), serving_suggestions (array of strings), region, course.
- Realistic quantities for 4 servings.
- Do NOT repeat any of these existing names: ${[...seen].slice(-120).join(', ')}`;

    try {
      const raw = await generateText({ system, user });
      const match = raw.match(/\[[\s\S]*\]/);
      if (!match) throw new Error('Model did not return a JSON array');
      const items = JSON.parse(match[0]);
      let batchAdded = 0;
      for (const item of items) {
        if (!item?.recipe_name) continue;
        const lower = item.recipe_name.trim().toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        collected.push({ ...item, servings: 4, dataStatus: 'ai_drafted_needs_review' });
        batchAdded += 1;
      }
      fs.writeFileSync(outFile, JSON.stringify(collected, null, 2) + '\n', 'utf8');
      console.log(`Batch ${batchNo}: added ${batchAdded} drafts (total in file: ${collected.length}).`);
      remaining -= n;
      if (remaining > 0) await sleep(2000);
    } catch (err) {
      const msg = String(err?.message || err);
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
        console.error(
          `\nStopped cleanly on Gemini 429 quota limit. Saved ${collected.length} drafts to ${path.relative(ROOT, outFile)}. Resume later with:\n  npm run generate:recipes -- --category "${category}" --count ${remaining}`
        );
        process.exit(0);
      }
      console.error(`Batch ${batchNo} failed:`, msg);
      process.exit(1);
    }
  }

  console.log(`\nDone! Review ${path.relative(ROOT, outFile)}, then merge with:\n  npm run import:recipes -- ${path.relative(ROOT, outFile)}`);
}

main();
