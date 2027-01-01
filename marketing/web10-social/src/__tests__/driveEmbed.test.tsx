import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { driveFile } from '@web10/discover/drive-embed';
import { PostBody } from '@/components/Feed/PostBody';
import { TextWithLinks } from '@/components/Feed/LinkEmbed';
import { sharedLink } from '@/context/UploadContext';
import { MarkdownText } from '../../../shared/discover/src/MarkdownText';

const ID = '01a2aeae-cc21-7fda-b888-33809b19cc5c';
const LINK = `https://drive.web10.app/drive/?file=${ID}`;

describe('Drive links in posts', () => {
  it('frames the read-only view and links to the full file', () => {
    render(<PostBody text={`Our plan ${LINK}`} />);
    const frame = screen.getByTitle('web10 Drive file');
    expect(frame).toHaveAttribute('src', `${LINK}&embed=1&theme=dark`);
    expect(frame.getAttribute('sandbox')).not.toContain('top-navigation');
    expect(screen.getByRole('link', { name: 'Open in web10 Drive' })).toHaveAttribute('href', LINK);
  });

  it('keeps the open file when the post around it updates', () => {
    const post = (likes: number) => <div><PostBody text={LINK} />{likes}</div>;
    const { rerender } = render(post(1));
    const frame = screen.getByTitle('web10 Drive file');
    rerender(post(2));
    expect(screen.getByTitle('web10 Drive file')).toBe(frame);
  });

  it('works in messages and Discover, but short previews keep a plain link', () => {
    const { rerender } = render(<TextWithLinks text={LINK} />);
    expect(screen.getByTestId('drive-embed')).toBeInTheDocument();
    rerender(<MarkdownText text={LINK} unfurlEndpoint="https://social.web10.app/preview/unfurl" />);
    expect(screen.getByTestId('drive-embed')).toBeInTheDocument();
    rerender(<PostBody text={LINK} density="light" />);
    expect(screen.queryByTestId('drive-embed')).toBeNull();
  });

  it.each([
    `https://drive.web10.app.evil.com/?file=${ID}`, `https://evil.com/drive/?file=${ID}`, `http://drive.web10.app/?file=${ID}`,
    `https://drive.web10.app:8443/?file=${ID}`, `https://a@drive.web10.app/?file=${ID}`, `https://drive.web10.app/craft/?file=${ID}`,
    'https://drive.web10.app/drive/', `https://drive.web10.app/?file=${encodeURIComponent('"><script>')}`, 'nope',
  ])('never frames %s', (href) => expect(driveFile(href, 'social.web10.app')).toBeNull());

  it('frames local Drive only from a local page, and drops extra parameters', () => {
    const local = `http://drive.localhost:4174/drive/?file=${ID}&panel=share`;
    expect(driveFile(local, 'social.web10.app')).toBeNull();
    expect(driveFile(local, 'social.localhost')?.embed).toBe(`http://drive.localhost:4174/drive/?file=${ID}&embed=1`);
  });

  it('frames categorical office routes and rejects unsafe variants', () => {
    for (const slug of ['docs', 'doc', 'sheets', 'slides', 'notes', 'boards', 'pdf', 'vector', 'cad', 'video']) {
      const href = `https://drive.web10.app/${slug}/${ID}`;
      expect(driveFile(href, 'social.web10.app')).toEqual({
        open: href,
        embed: `${href}?embed=1`,
      });
    }
    expect(driveFile(`https://drive.web10.app/docs/${ID}?panel=share`, 'social.web10.app')).toEqual({
      open: `https://drive.web10.app/docs/${ID}`,
      embed: `https://drive.web10.app/docs/${ID}?embed=1`,
    });
    expect(driveFile(`https://drive.web10.app/craft/${ID}`, 'social.web10.app')).toBeNull();
    expect(driveFile(`https://drive.web10.app/docs/${ID}/extra`, 'social.web10.app')).toBeNull();
    expect(driveFile('https://drive.web10.app/docs/bad', 'social.web10.app')).toBeNull();
  });
});

describe('starting a post from another app', () => {
  it('accepts only a plain web link', () => {
    expect(sharedLink(LINK)).toBe(LINK);
    expect(sharedLink('https://x.y/<img src=x>')).not.toMatch(/[<>]/);
    for (const bad of [null, 'hello', 'javascript:alert(1)', 'https://a:b@x.y/']) expect(sharedLink(bad)).toBeUndefined();
  });
});
