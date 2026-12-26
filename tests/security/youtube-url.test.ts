import { describe, expect, it } from 'vitest';
import { isYouTubeUrl } from '../../packages/bot/src/modules/music/youtubeUrl.js';

describe('isYouTubeUrl', () => {
  it.each(['https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'http://youtube.com/shorts/abc'])(
    'accepts %s', (url) => expect(isYouTubeUrl(url)).toBe(true));

  it.each([
    'https://youtube.com@10.0.0.1/', 'http://youtu.be.example.com/', 'https://youtube.community/x',
    'ftp://youtube.com/x', 'never gonna give you up',
  ])('rejects %s', (url) => expect(isYouTubeUrl(url)).toBe(false));
});
