import { expect, type Page } from '@playwright/test';

// The page cannot query the closed shadow root. Drive real input using Chromium's
// accessibility tree, and check that page scripts have no handle on its controls.
export async function tooltip(page: Page) {
  const host = page.locator('#gloss-extension-host');
  await host.waitFor({ state: 'attached' });
  expect(await host.evaluate((node) => node.shadowRoot === null)).toBe(true);
  const session = await page.context().newCDPSession(page);
  const press = async (name: string, click = true, role = 'button') => {
    let box: number[] | undefined;
    await expect
      .poll(
        async () => {
          const { nodes } = await session.send('Accessibility.getFullAXTree');
          const button = nodes.find((n) => n.role?.value === role && n.name?.value.includes(name));
          if (!button?.backendDOMNodeId) return false;
          // A long definition list scrolls independently of the page.
          if (click)
            await session.send('DOM.scrollIntoViewIfNeeded', {
              backendNodeId: button.backendDOMNodeId,
            });
          box = (await session.send('DOM.getBoxModel', { backendNodeId: button.backendDOMNodeId }))
            .model.content;
          return true;
        },
        { message: 'Find Gloss button ' + name },
      )
      .toBe(true);
    if (click && box) await page.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
  };
  // Everything a screen reader would find, to check that an answer is hidden.
  const text = async () => {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    return nodes.map((n) => n.name?.value ?? '').join('\n');
  };
  return Object.assign(press, { text });
}
