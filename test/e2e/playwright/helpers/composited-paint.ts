import { expect, test, type Locator } from '@playwright/test';

/**
 * Asserts that the whole box of `target` reaches the screen.
 *
 * `page.screenshot()` cannot tell: in WebKit it repaints the page flattened, without the
 * compositor, so an element the compositor clips still shows up whole. That is how the page
 * options menu went out cut off at the sidebar edge in Safari (#2801) while clicks, hit-testing
 * and screenshots all reported it intact. Screencast frames are what the compositor produced.
 *
 * The target is covered with a flat colour for the duration of the check, which keeps the
 * result independent of fonts, platform and the lossy frame encoding. No baseline image.
 */
export async function expectFullyComposited(target: Locator): Promise<void> {
    const page = target.page();
    let frame: Buffer | undefined;
    await page.screencast.start({ onFrame: ({ data }) => void (frame = data), quality: 90 });
    const tint = await target.evaluateHandle(element => {
        const cover = document.createElement('div');
        cover.style.cssText = 'position:absolute;inset:0;z-index:2147483647;background:#f0f;pointer-events:none';
        element.append(cover);
        return cover;
    });

    try {
        const box = (await target.boundingBox())!;
        // A frame is emitted when the compositor draws; poll until one shows the tint in place.
        await expect
            .poll(
                () =>
                    frame === undefined
                        ? 0
                        : page.evaluate(
                              async ({ jpeg, box }) => {
                                  const bytes = Uint8Array.from(atob(jpeg), char => char.charCodeAt(0));
                                  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
                                  const canvas = document.createElement('canvas');
                                  canvas.width = bitmap.width;
                                  canvas.height = bitmap.height;
                                  const context = canvas.getContext('2d')!;
                                  context.drawImage(bitmap, 0, 0);
                                  // Frames are scaled to fit; stay 2px inside the box, clear of blended edges.
                                  const scale = bitmap.width / window.innerWidth;
                                  const left = Math.ceil((box.x + 2) * scale);
                                  const top = Math.ceil((box.y + 2) * scale);
                                  const width = Math.floor((box.width - 4) * scale);
                                  const height = Math.floor((box.height - 4) * scale);
                                  const { data } = context.getImageData(left, top, width, height);
                                  let tinted = 0;
                                  for (let i = 0; i < data.length; i += 4) {
                                      if (data[i] > 200 && data[i + 1] < 80 && data[i + 2] > 200) tinted++;
                                  }
                                  return tinted / (width * height);
                              },
                              { jpeg: frame.toString('base64'), box },
                          ),
                { message: 'share of the element box that reached the screen' },
            )
            .toBeGreaterThan(0.99);
    } catch (error) {
        if (frame) await test.info().attach('composited-frame', { body: frame, contentType: 'image/jpeg' });
        throw error;
    } finally {
        await tint.evaluate(cover => cover.remove());
        await page.screencast.stop();
    }
}
