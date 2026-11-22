// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act, createElement } from 'react';
import { HorrorFeed } from '../src/ui/components/HorrorFeed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Horror window (camera feed)', () => {
  it('without WebGL it shows NO SIGNAL instead of crashing, and keeps the camera HUD', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(createElement(HorrorFeed, { scene: { watcher: 0, dark: 0 }, visuals: [] })); });
    for (let i = 0; i < 50 && !el.textContent?.includes('NO SIGNAL'); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(el.textContent).toContain('NO SIGNAL');
    expect(el.textContent).toContain('REC');
    expect(el.textContent).toMatch(/03:1\d:\d\d/); // the camcorder clock is always the middle of the night
    act(() => root.unmount());
  });
});
