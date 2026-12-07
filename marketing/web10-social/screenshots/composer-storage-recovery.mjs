// Real composer, H.264 decode, poster capture and two-origin browser transfer.
// Signing/confirm/create are fixtures. No live node, storage credentials or real posts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer as createVite } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const long = process.env.LONG_SHORT_FIXTURE === '1';
const seconds = long ? 601 : 3;
const output = path.resolve(root, `../../.context/composer-storage-recovery${long ? '-long' : ''}`);
await mkdir(output, { recursive: true });
const clip = path.join(output, 'fixture.mp4');
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
  long ? 'testsrc2=s=160x90:r=1' : 'testsrc2=s=480x270:r=24',
  ...(long ? [] : ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-c:a', 'aac']),
  '-t', String(seconds), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', clip]);
const buffer = await readFile(clip);

let mode, origin;
let heldTransfer;
const traffic = [];
let shortOutput, originalOutput, landscapeOutput, portraitOutput;
const storage = createServer((req, res) => {
  const video = req.url === '/video';
  const capture = ['/short', '/landscape', '/portrait'].includes(req.url) || (video && mode === 'short-down');
  const entry = { method: req.method, path: req.url, bytes: 0 };
  traffic.push(entry);
  if (!(video && mode === 'preflight' && req.method === 'OPTIONS')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  const chunks = [];
  req.on('data', chunk => {
    entry.bytes += chunk.length;
    if (capture) chunks.push(chunk);
    if (video && mode === 'disconnect') req.socket.destroy();
  });
  req.on('end', async () => {
    if (video && mode === 'hold-video') {
      res.once('close', heldTransfer.closed.resolve);
      heldTransfer.opened.resolve();
      return;
    }
    if (capture) {
      const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
      const bytes = Buffer.from(await form.get('file').arrayBuffer());
      if (video) originalOutput = bytes;
      else if (req.url === '/landscape') landscapeOutput = bytes;
      else if (req.url === '/portrait') portraitOutput = bytes;
      else shortOutput = bytes;
    }
    if (req.url === '/short') {
      if (mode === 'short-down') { res.writeHead(503).end(); return; }
    }
    if (video && mode === 'unreadable') res.removeHeader('Access-Control-Allow-Origin');
    res.writeHead(video && mode === '413' ? 413 : 204).end();
  });
});
const vite = await createVite({ root, configFile: path.join(root, 'screenshots/vite.config.ts'),
  server: { host: '127.0.0.1', port: 4595, strictPort: false, hmr: false }, clearScreen: false });
let browser;
try {
  await vite.listen();
  origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await new Promise(resolve => storage.listen(0, '127.0.0.1', resolve));
  const storageOrigin = `http://127.0.0.1:${storage.address().port}`;
  // Do not use Playwright request routing here: interception can skip native
  // CORS preflights. Synthetic external hostname lookups fail locally instead.
  browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  const receipt = [];
  for (const [width, failure, message] of long ? [] : [
    [1440, 'preflight', /Couldn’t get a response/], [375, '413', /Try a smaller copy/],
    [375, 'unreadable', /Couldn’t get a response/], [375, 'disconnect', /Couldn’t get a response/],
  ]) {
    const start = traffic.length;
    mode = failure;
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    const errors = [];
    const transfers = [];
    page.on('console', message => {
      const text = message.text();
      if (text.includes('storage transfer started')) transfers.push(text);
      if (/\[social-(media|composer)\]|CORS policy/.test(text)) console.log(text);
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/screenshots/harness/index.html?screen=composer&storageFixture=${encodeURIComponent(storageOrigin)}`);
    await page.getByTestId('composer-title').fill('Worried Blues');
    await page.getByTestId('composer-textarea').fill('A recording for the Music tab.');
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer });
    await page.getByTestId('mark-as-music-toggle').getByRole('checkbox').check();
    await page.getByTestId('post-submit').click();
    const error = page.getByTestId('composer-error');
    await error.waitFor({ timeout: 8000 }).catch(cause => {
      throw new Error(`Expected ${failure}; traffic=${JSON.stringify(traffic.slice(start))}; pageErrors=${JSON.stringify(errors)}`, { cause });
    });
    assert.match(await error.innerText(), message);
    assert.equal(await page.getByTestId('composer-title').inputValue(), 'Worried Blues');
    assert.equal(await page.getByTestId('mark-as-music-toggle').getByRole('checkbox').isChecked(), true);
    assert.equal(await page.getByTestId('composer-access-recovery').count(), 0);
    assert.equal(await page.evaluate(() => (window.__mentionWrites || []).length), 0);
    const failedTraffic = traffic.slice(start);
    assert.equal(failedTraffic.filter(r => r.path === '/video' && r.method === 'OPTIONS').length, 1);
    const failedVideoPosts = failedTraffic.filter(r => r.path === '/video' && r.method === 'POST');
    // One poster + one video from the app; Chromium can replay at the socket
    // layer after a reset, so count app attempts separately from wire attempts.
    assert.equal(transfers.length, 2);
    if (failure !== 'disconnect') assert.equal(failedVideoPosts.length, failure === 'preflight' ? 0 : 1);
    if (failure === 'unreadable') assert.ok(failedVideoPosts[0].bytes > buffer.length);
    if (failure === 'disconnect') {
      assert.ok(failedVideoPosts.length > 0);
      assert.ok(failedVideoPosts.every(post => post.bytes > 0 && post.bytes < buffer.length));
    }
    await error.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: path.join(output, `${failure}-${width}.png`) });

    mode = 'ok';
    const retryStart = traffic.length;
    await page.getByTestId('post-submit').click();
    await page.waitForFunction(() => window.__mentionWrites?.length === 1);
    const [post] = await page.evaluate(() => window.__mentionWrites);
    assert.deepEqual(post.tags, ['music']);
    assert.deepEqual(post.media_refs, ['me/video']);
    assert.equal(post.title, 'Worried Blues');
    assert.equal(post.text, 'A recording for the Music tab.');
    const videoPosts = traffic.slice(retryStart).filter(r => r.path === '/video' && r.method === 'POST');
    assert.equal(videoPosts.length, 1);
    assert.ok(videoPosts[0].bytes > buffer.length); // actual multipart body includes the H.264 file
    assert.deepEqual(errors, []);
    receipt.push({ width, failure, failedTraffic, retryVideoPosts: videoPosts.length, postCount: 1 });
    await context.close();
  }
  for (const width of long ? [375] : [1440, 375]) {
    const start = traffic.length;
    mode = 'short-down';
    shortOutput = undefined;
    originalOutput = undefined;
    const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: 'light' });
    page.on('console', message => {
      if (/\[video-editor\]|\[social-(media|composer)\]/.test(message.text())) console.log(message.text());
    });
    page.on('pageerror', error => console.warn(error.message));
    await page.goto(`${origin}/screenshots/harness/index.html?screen=composer&storageFixture=${encodeURIComponent(storageOrigin)}`);
    await page.getByTestId('composer-title').fill('Original and crop');
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer });
    await page.getByTestId('mark-as-music-toggle').getByRole('checkbox').check();
    assert.equal(await page.getByRole('radio', { name: /^Original video/ }).isChecked(), true);
    await page.getByRole('radio', { name: /^Video \+ Short/ }).check();
    assert.equal(await page.getByTestId('post-submit').isEnabled(), false);
    await page.getByTestId('composer-short-cut').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, `short-destination-${width}.png`) });
    await page.getByTestId('composer-short-cut').click();
    const editor = page.getByRole('dialog', { name: 'Crop for Shorts' });
    await editor.getByRole('button', { name: 'Apply 9:16 crop' }).waitFor({ timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="video-editor-apply"]')?.disabled === false);
    await editor.screenshot({ path: path.join(output, `short-crop-${width}.png`) });
    if (long) {
      await editor.getByRole('button', { name: 'Apply 9:16 crop' }).click();
      await editor.getByRole('button', { name: 'Cancel edit' }).click();
      await editor.waitFor({ state: 'detached' });
      assert.equal(await page.getByTestId('composer-title').inputValue(), 'Original and crop');
      assert.equal(await page.getByTestId('post-submit').isEnabled(), false);
      await page.getByTestId('composer-short-cut').click();
      receipt.push({ width, canceledEncodingPreservedDraft: true });
    }
    await editor.getByRole('button', { name: 'Apply 9:16 crop' }).click();
    await page.getByRole('button', { name: 'Edit Shorts crop' }).waitFor({ timeout: 30000 });
    await page.getByTestId('post-submit').click();
    await page.getByTestId('composer-error').getByText('Media storage couldn’t accept the upload right now. Try again shortly.').waitFor();
    assert.equal(await page.evaluate(() => (window.__mentionWrites || []).length), 0);
    mode = 'ok';
    await page.getByTestId('post-submit').click();
    await page.waitForFunction(() => window.__mentionWrites?.length === 1);
    const [post] = await page.evaluate(() => window.__mentionWrites);
    assert.deepEqual(post.tags, ['short', 'music']);
    assert.deepEqual(post.media_refs, ['me/video']);
    assert.equal(post.short_media_ref, 'me/short');
    const posts = traffic.slice(start).filter(row => row.method === 'POST');
    assert.equal(posts.filter(row => row.path === '/video').length, 1);
    assert.equal(posts.filter(row => row.path === '/short').length, 2);
    assert.deepEqual(originalOutput, buffer);
    const shortFile = path.join(output, `encoded-short-${width}.mp4`);
    await writeFile(shortFile, shortOutput);
    const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', shortFile], { encoding: 'utf8' }));
    const video = info.streams.find(stream => stream.codec_type === 'video');
    if (!long) assert.equal(info.streams.find(stream => stream.codec_type === 'audio')?.codec_name, 'aac');
    assert.ok(Math.abs(video.width - video.height * 9 / 16) <= 2);
    assert.ok(Math.abs(Number(info.format.duration) - seconds) < 0.1);
    receipt.push({ width, shortRetry: true, originalPosts: 1, cropPosts: 2, crop: [video.width, video.height], duration: info.format.duration });
    await page.close();
  }
  if (!long) {
    const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
    await page.goto(`${origin}/screenshots/harness/index.html?screen=feed&storageFixture=${encodeURIComponent(storageOrigin)}`);
    const sheet = page.getByTestId('new-post-sheet');
    async function openDraft(title, attach = false) {
      await page.getByRole('button', { name: 'New post', exact: true }).first().click();
      await sheet.getByTestId('composer-title').fill(title);
      if (attach) await sheet.locator('input[type="file"][multiple]').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer });
    }
    await openDraft('Close while uploading', true);
    mode = 'hold-video';
    heldTransfer = { opened: Promise.withResolvers(), closed: Promise.withResolvers() };
    await sheet.getByTestId('post-submit').click();
    async function within(promise) {
      let timer;
      try {
        return await Promise.race([promise, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Storage did not observe the expected transfer event')), 8000);
        })]);
      } finally { clearTimeout(timer); }
    }
    await within(heldTransfer.opened.promise);
    await sheet.getByTestId('new-post-sheet-close').click();
    await within(heldTransfer.closed.promise);
    await openDraft('Replacement after cancel');
    assert.equal(await page.evaluate(() => (window.__mentionWrites || []).length), 0);
    assert.equal(await sheet.getByTestId('composer-title').inputValue(), 'Replacement after cancel');
    await sheet.getByTestId('new-post-sheet-close').click();

    mode = 'ok';
    await page.evaluate(() => sessionStorage.setItem('fixture:delayCreate', 'yes'));
    await openDraft('Already sent to the node', true);
    await sheet.getByTestId('post-submit').click();
    await page.waitForFunction(() => typeof window.__releaseStoragePublish === 'function');
    await sheet.getByTestId('new-post-sheet-close').click();
    await openDraft('Replacement after commit');
    await page.evaluate(() => window.__releaseStoragePublish());
    await page.waitForFunction(() => window.__storagePublishReleased === true);
    assert.equal(await sheet.getByTestId('composer-title').inputValue(), 'Replacement after commit');
    assert.equal(await page.evaluate(() => window.__mentionWrites.length), 1);
    receipt.push({ width: 375, closedTransferAborted: true, postsAfterTransferCancel: 0, latePublishReplyPreservedReplacement: true });
    await page.close();
  }
  if (!long) {
    const portraitFile = path.join(output, 'portrait-fixture.mp4');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
      'testsrc2=s=256x320:r=24', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', portraitFile]);
    const portrait = await readFile(portraitFile);
    for (const destination of ['landscape', 'portrait-both', 'portrait-video']) {
      const start = traffic.length;
      const usePortrait = destination !== 'landscape';
      const keepPortrait = destination === 'portrait-both';
      const width = usePortrait ? 375 : 1440;
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: 'light' });
      await page.goto(`${origin}/screenshots/harness/index.html?screen=composer&storageFixture=${encodeURIComponent(storageOrigin)}`);
      await page.getByTestId('composer-title').fill('Landscape crop');
      await page.locator('input[type="file"][multiple]').setInputFiles({ name: usePortrait ? 'portrait.mp4' : 'fixture.mp4', mimeType: 'video/mp4', buffer: usePortrait ? portrait : buffer });
      if (usePortrait) {
        assert.equal(await page.getByRole('radio', { name: /^Short only/ }).isChecked(), true);
        assert.equal(await page.getByTestId('composer-short-cut').count(), 0);
        await page.getByRole('radio', { name: keepPortrait ? /^Video \+ Short/ : /^Video only/ }).check();
      }
      const cropButton = page.getByRole('button', { name: 'Crop for Video' });
      await cropButton.evaluate(button => button.scrollIntoView({ block: 'center' }));
      assert.equal(await page.getByTestId('post-submit').isEnabled(), !usePortrait);
      await page.screenshot({ path: path.join(output, `landscape-destination-${destination}-${width}.png`) });
      await cropButton.click();
      const editor = page.getByRole('dialog', { name: 'Crop for Video' });
      await editor.getByRole('button', { name: 'Apply 16:9 crop' }).click();
      await page.getByRole('status').filter({ hasText: 'Crop ready' }).waitFor();
      await page.getByTestId('post-submit').click();
      await page.waitForFunction(() => window.__mentionWrites?.length === 1);
      const [post] = await page.evaluate(() => window.__mentionWrites);
      assert.deepEqual(post.media_refs, ['me/landscape']);
      assert.equal(post.short_media_ref, keepPortrait ? 'me/portrait' : undefined);
      assert.equal(post.short_media_original, keepPortrait ? true : undefined);
      assert.deepEqual(post.tags, keepPortrait ? ['short'] : undefined);
      const uploads = traffic.slice(start).filter(row => row.method === 'POST').map(row => row.path);
      assert.equal(uploads.filter(route => route === '/landscape').length, 1);
      assert.equal(uploads.filter(route => route === '/portrait').length, keepPortrait ? 1 : 0);
      assert.equal(uploads.filter(route => route === '/video' || route === '/short').length, 0);
      if (keepPortrait) assert.deepEqual(portraitOutput, portrait);
      const encoded = path.join(output, `landscape-${destination}-${width}.mp4`);
      await writeFile(encoded, landscapeOutput);
      const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', encoded], { encoding: 'utf8' }));
      const video = info.streams.find(stream => stream.codec_type === 'video');
      assert.ok(Math.abs(video.height - video.width * 9 / 16) <= 2);
      receipt.push({ width, destination, landscapeDimensions: [video.width, video.height], uploads });
      await page.close();
    }
  }
  if (!long) {
    const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
    await page.goto(`${origin}/screenshots/harness/index.html?screen=feed`);
    await page.getByRole('button', { name: 'New post', exact: true }).first().click();
    const sheet = page.getByTestId('new-post-sheet');
    await sheet.getByTestId('composer-title').fill('Keep this draft');
    await sheet.locator('input[type="file"][multiple]').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer });
    await sheet.getByRole('radio', { name: /^Video \+ Short/ }).check();
    await sheet.getByRole('button', { name: 'Crop for Shorts' }).click();
    const editor = page.getByRole('dialog', { name: 'Crop for Shorts' });
    await editor.waitFor();
    await page.keyboard.press('Escape');
    await editor.waitFor({ state: 'detached' });
    assert.equal(await sheet.getByTestId('composer-title').inputValue(), 'Keep this draft');
    assert.equal(await sheet.getByTestId('media-tray').count(), 1);
    assert.equal(await sheet.getByRole('radio', { name: /^Video \+ Short/ }).isChecked(), true);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    receipt.push({ width: 375, cropEscapePreservesDraft: true });
    await page.close();
  }
  if (!long) {
    const start = traffic.length;
    mode = 'ok';
    const page = await browser.newPage({ viewport: { width: 375, height: 900 } });
    await page.goto(`${origin}/screenshots/harness/index.html?screen=composer&storageFixture=${encodeURIComponent(storageOrigin)}`);
    await page.getByTestId('composer-title').fill('Short only');
    await page.locator('input[type="file"][multiple]').setInputFiles({ name: 'fixture.mp4', mimeType: 'video/mp4', buffer });
    await page.getByRole('radio', { name: /^Short only/ }).check();
    await page.getByTestId('composer-short-cut').click();
    const editor = page.getByRole('dialog', { name: 'Crop for Shorts' });
    await editor.getByRole('button', { name: 'Close' }).click();
    assert.equal(await page.getByTestId('post-submit').isEnabled(), false);
    await page.getByTestId('composer-short-cut').click();
    await editor.getByRole('button', { name: 'Apply 9:16 crop' }).click();
    await page.getByRole('status').filter({ hasText: 'Crop ready' }).waitFor();
    await page.getByTestId('post-submit').click();
    await page.waitForFunction(() => window.__mentionWrites?.length === 1);
    const [post] = await page.evaluate(() => window.__mentionWrites);
    assert.deepEqual(post.media_refs, ['me/short']);
    assert.deepEqual(post.tags, ['short']);
    assert.equal(post.short_media_ref, undefined);
    assert.equal(traffic.slice(start).filter(row => row.path === '/video').length, 0);
    assert.equal(traffic.slice(start).filter(row => row.path === '/short' && row.method === 'POST').length, 1);
    receipt.push({ width: 375, shortOnly: true, originalPosts: 0, cropPosts: 1 });
    await page.close();
  }
  await writeFile(path.join(output, 'receipt.json'), JSON.stringify(receipt, null, 2));
} finally {
  await browser?.close();
  await vite.close();
  if (storage.listening) await new Promise(resolve => storage.close(resolve));
}
