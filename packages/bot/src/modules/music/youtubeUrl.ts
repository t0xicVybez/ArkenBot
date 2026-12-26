/**
 * Decides whether a `/play` query is a YouTube link. It compares the parsed
 * hostname, because a prefix match also accepts `youtube.com@10.0.0.1`.
 */
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'youtu.be', 'www.youtu.be']);

export function isYouTubeUrl(query: string): boolean {
  try {
    const url = new URL(query);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password && YOUTUBE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}
