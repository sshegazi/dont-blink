/**
 * Second screen for the operator. The Control Center and Admin Mode are drawn into a separate browser
 * window by the SAME page (a React portal), so there is only one copy of the game: the window shows
 * the live run, it does not run a second one. The page that owns the game must stay open and visible.
 */

/** Copies the page's styles into another document, with absolute addresses so fonts and images load. */
export function cloneStyles(from: Document, to: Document): void {
  for (const node of Array.from(from.querySelectorAll('link[rel="stylesheet"], style'))) {
    if (node instanceof HTMLLinkElement) {
      const link = to.createElement('link');
      link.rel = 'stylesheet';
      link.href = node.href; // the resolved, absolute address
      to.head.appendChild(link);
    } else {
      const style = to.createElement('style');
      style.textContent = node.textContent;
      to.head.appendChild(style);
    }
  }
  to.documentElement.className = from.documentElement.className;
  to.documentElement.lang = from.documentElement.lang;
  to.body.className = from.body.className;
}

export type OpenResult = 'opened' | 'focused' | 'blocked';
export interface MirrorSnapshot { root: HTMLElement | null }

export class MirrorWindow {
  private win: Window | null = null;
  private snap: MirrorSnapshot = { root: null };
  private listeners = new Set<() => void>();
  private poll: number | undefined;

  constructor(private opener: Window = window) {
    // Closing or reloading the main page closes the second screen: it cannot work without it.
    opener.addEventListener('pagehide', () => this.close());
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): MirrorSnapshot => this.snap;

  open(): OpenResult {
    if (this.win && !this.win.closed) { this.win.focus(); return 'focused'; }
    const win = this.opener.open('', 'dont-blink-operator', 'popup=yes,width=1280,height=860');
    if (!win) return 'blocked';
    const doc = win.document;
    doc.head.replaceChildren();
    doc.body.replaceChildren();
    doc.title = 'DON’T BLINK: operator console';
    const viewport = doc.createElement('meta');
    viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1';
    doc.head.appendChild(viewport);
    cloneStyles(this.opener.document, doc);
    const root = doc.createElement('div');
    root.id = 'operator-root';
    doc.body.appendChild(root);
    doc.documentElement.dataset.effects = this.opener.document.documentElement.dataset.effects ?? 'full';
    win.addEventListener('pagehide', () => { if (this.win === win) this.closed(); });
    this.poll = this.opener.setInterval(() => { if (win.closed) this.closed(); }, 1000);
    this.win = win;
    this.snap = { root };
    this.emit();
    win.focus();
    return 'opened';
  }

  close(): void {
    const w = this.win;
    this.closed();
    if (w && !w.closed) w.close();
  }

  /** The window the portal draws into, or null while closed (for effects that must follow it). */
  get window(): Window | null { return this.win && !this.win.closed ? this.win : null; }

  private closed(): void {
    if (this.poll !== undefined) { this.opener.clearInterval(this.poll); this.poll = undefined; }
    if (!this.win && this.snap.root === null) return;
    this.win = null;
    this.snap = { root: null };
    this.emit();
  }

  private emit(): void { this.listeners.forEach((l) => l()); }
}

export const mirror = new MirrorWindow();
