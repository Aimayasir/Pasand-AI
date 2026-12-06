export function buildYoutubeSearchUrl(recipeName = '') {
  const q = `${String(recipeName || '').trim()} recipe`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export function buildYoutubeEmbedUrl(videoId = '') {
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(String(videoId || '').trim())}?rel=0`;
}

export function buildYoutubeWatchUrl(videoId = '') {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(String(videoId || '').trim())}`;
}
