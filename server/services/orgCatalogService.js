import { embedText } from '../rag/embeddings.js';
import { cosineSimilarity } from '../rag/vector.js';
import { listCatalogItems } from '../models/orgModel.js';

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function parseCatalogUpload(rawInput, format = 'json') {
  const errors = [];
  let rawRows = [];

  if (format === 'json' || Array.isArray(rawInput)) {
    const parsed = Array.isArray(rawInput) ? rawInput : JSON.parse(String(rawInput || '[]'));
    if (!Array.isArray(parsed)) {
      throw new Error('JSON catalog must be an array of items.');
    }
    rawRows = parsed;
  } else if (format === 'csv') {
    const lines = String(rawInput || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new Error('CSV must include a header row and at least one item row.');
    }
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? '';
      });
      rawRows.push(obj);
    }
  } else {
    throw new Error('Unsupported format. Use json or csv.');
  }

  const validItems = [];
  rawRows.forEach((row, idx) => {
    const title = String(row.title || row.name || row.recipe_name || '').trim();
    if (!title) {
      errors.push(`Row ${idx + 1}: missing title/name`);
      return;
    }
    const rawCat = String(row.category || 'recipes').toLowerCase().trim();
    const category = ['recipes', 'fashion', 'travel'].includes(rawCat) ? rawCat : 'recipes';
    const description = String(row.description || row.notes || '').trim();
    const rawPrice = row.pricePkr ?? row.price_pkr ?? row.price ?? null;
    const pricePkr =
      rawPrice !== null && rawPrice !== '' && Number.isFinite(Number(rawPrice))
        ? Number(rawPrice)
        : null;
    const rawTags = row.tags || '';
    const tags = Array.isArray(rawTags)
      ? rawTags.map((t) => String(t).trim()).filter(Boolean)
      : String(rawTags)
          .split(/[|;,]/)
          .map((t) => t.trim())
          .filter(Boolean);

    validItems.push({
      externalId: String(row.externalId || row.external_id || row.id || `item-${idx + 1}`),
      category,
      title,
      description,
      pricePkr,
      tags,
      metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    });
  });

  return {
    items: validItems,
    errors,
    preview: validItems.slice(0, 10),
  };
}

export async function embedCatalogItems(items = [], customEmbedFn = null) {
  const embedFn = customEmbedFn || ((txt) => embedText(txt, { taskType: 'RETRIEVAL_DOCUMENT' }));
  const enriched = [];

  for (const item of items) {
    const text = `${item.title}. Category: ${item.category}. ${item.description}. Tags: ${(item.tags || []).join(', ')}`;
    let embedding = [];
    try {
      embedding = await embedFn(text);
    } catch {
      embedding = [];
    }
    enriched.push({ ...item, embedding });
  }
  return enriched;
}

export async function retrieveTenantCatalog(
  db,
  { orgId, category = '', queryText = '', embedFn = null, limit = 8 }
) {
  const items = listCatalogItems(db, orgId, { category, includeEmbeddings: true });
  if (!items.length) return [];

  let queryEmbedding = null;
  const hasEmbeddings = items.some((i) => Array.isArray(i.embedding) && i.embedding.length > 0);
  if (hasEmbeddings && queryText) {
    try {
      const fn = embedFn || ((txt) => embedText(txt, { taskType: 'RETRIEVAL_QUERY' }));
      queryEmbedding = await fn(queryText);
    } catch {
      queryEmbedding = null;
    }
  }

  const tokens = String(queryText || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const scored = items
    .map((item) => {
      const vecScore =
        queryEmbedding && Array.isArray(item.embedding) && item.embedding.length > 0
          ? cosineSimilarity(queryEmbedding, item.embedding)
          : 0;

      const haystack = `${item.title} ${item.description} ${(item.tags || []).join(' ')}`.toLowerCase();
      let kwScore = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) kwScore += 0.35;
      }
      return { item, score: vecScore + kwScore };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);

  return scored;
}
