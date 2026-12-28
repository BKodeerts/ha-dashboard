import { createRoot, type Root } from 'react-dom/client';
import { App } from './app/App';
import type { ConfigLayer, LovelaceCardConfig } from './config/config';
// Registers `<ha-dashboard-panel-editor>`, the GUI Lovelace mounts inside the
// "Edit card" dialog for `getConfigElement()` below.
import './editor';
import { panelBackend, readSnapshot, standaloneBackend } from './ha/backend';
import { HassProvider } from './ha/HassProvider';
import { MOCK_CARD_CONFIG, mockBackend } from './ha/mock';
import type { HaBackend, HomeAssistant } from './ha/types';
import { Icon } from './ui/Icon';
import fontFaces from './ui/fonts.css?inline';
import styles from './ui/styles.css?inline';

/**
 * `@font-face` rules are ignored inside a shadow root, so the self-hosted
 * webfonts are declared on the document instead. They are embedded as data URIs
 * (see scripts/fetch-fonts.mjs) — no CDN, which matters for LAN-only tablets.
 *
 * Set `fonts="off"` on the element to skip this and supply the families yourself.
 */
function ensureFonts(): void {
  if (document.querySelector('style[data-ha-dashboard-fonts]')) return;
  const style = document.createElement('style');
  style.dataset.haDashboardFonts = 'true';
  style.textContent = fontFaces;
  document.head.appendChild(style);
}

/**
 * Walks up from `start` through the *composed* tree — hopping from a shadow
 * root to its host wherever `Element.closest()` can't follow, since that
 * stops at the first shadow boundary it meets — looking for `selector`.
 *
 * Lovelace's own `hui-view-container` (id `view`) wraps every card, this one
 * included, in its own bottom padding — invisible in a normal, scrollable
 * dashboard, but on this app's fixed-viewport, non-scrolling layout (see the
 * `env(safe-area-inset-top)` note in styles.css for the matching top-side
 * fix) it's enough by itself to make the *outer* HA page scrollable by a few
 * pixels, the same failure mode. It lives outside this element's own shadow
 * root, typically behind one or more of HA's own, so a stylesheet rule here
 * can't reach it — only walking the live DOM and setting an inline style can.
 */
function pierceAncestor(start: Element, selector: string): HTMLElement | null {
  let node: Element | null = start;
  while (node) {
    const match = node.closest(selector);
    if (match) return match as HTMLElement;
    const root = node.getRootNode();
    node = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}

/**
 * Best-effort, not load-bearing: if `hui-view-container` isn't there (the
 * standalone/mock builds, or an HA version that renamed it), this is a no-op.
 */
function ensureNoOuterScroll(from: Element): void {
  const container = pierceAncestor(from, 'hui-view-container, #view');
  if (container) container.style.paddingBottom = '0px';
}

type Mode = 'panel' | 'standalone' | 'mock';

/**
 * The single mount point for every target: HA's `panel_custom` sets `hass` on it,
 * the standalone build creates it with `mode="standalone"`, and `mode="mock"`
 * runs the whole UI against the mock backend with no Home Assistant at all.
 *
 * Everything renders inside a shadow root with the stylesheet inlined, so the
 * dashboard cannot style — or be styled by — the HA frontend around it.
 */
export class HaDashboardPanel extends HTMLElement {
  static observedAttributes = ['mode'];

  #root: Root | null = null;
  #mountPoint: HTMLDivElement | null = null;
  #hass: HomeAssistant | null = null;
  #backend: HaBackend | null = null;
  #panelConfig: ConfigLayer | undefined;
  #starting = false;
  #preview = false;
  #darkMode: boolean | undefined;
  #darkModeListeners = new Set<(dark: boolean | undefined) => void>();
  #lastTouchY: number | null = null;
  #touchStartX: number | null = null;
  #touchStartY: number | null = null;
  #touchAxis: 'x' | 'y' | null = null;

  /* ── properties HA's panel_custom sets ─────────────────────────────────── */

  set hass(value: HomeAssistant) {
    const first = this.#hass === null;
    this.#hass = value;
    if (first) {
      this.#darkMode = value.themes?.darkMode;
      void this.#start();
      return;
    }

    /* HA replaces `hass` on every change, its own theme included. Only the
       scheme is worth waking React for; everything else rides the state feed. */
    const dark = value.themes?.darkMode;
    if (dark !== this.#darkMode) {
      this.#darkMode = dark;
      for (const listener of this.#darkModeListeners) listener(dark);
    }
  }

  get hass(): HomeAssistant | null {
    return this.#hass;
  }

  /** `panel.config` carries whatever sits under `config:` in configuration.yaml. */
  set panel(value: { config?: ConfigLayer } | null) {
    this.#panelConfig = value?.config;
  }

  /**
   * Lovelace's card entry point — lets this element double as a
   * `type: custom:ha-dashboard-panel` card in a panel-mode view. Unlike a
   * `panel_custom` panel, a Lovelace dashboard is eligible for "Set as default
   * dashboard" (see README.md for the YAML and the kiosk-mode note).
   */
  setConfig(config: LovelaceCardConfig): void {
    const { type: _type, ...rest } = config;
    this.#panelConfig = rest;
  }

  /** Lovelace's masonry view sizes cards off this; the panel view ignores it. */
  getCardSize(): number {
    return 3;
  }

  /** The GUI tab of the "Edit card" dialog — see `editor.tsx`. */
  static getConfigElement(): HTMLElement {
    return document.createElement('ha-dashboard-panel-editor');
  }

  /** What a freshly-dragged-in card starts with, before anyone has edited it. */
  static getStubConfig(): LovelaceCardConfig {
    return { type: 'custom:ha-dashboard-panel' };
  }

  /**
   * Lovelace's edit mode. Every view sets `preview = lovelace.editMode` on its
   * cards (`hui-view.ts`, `hui-panel-view.ts`), and `hui-card` mirrors it
   * onto the legacy `editMode`. The "Edit card" dialog's preview sets it too.
   *
   * While it's on, the whole app gives way to a small label card: the
   * full-viewport shell would otherwise cover the edit screen (see the
   * `:host` height note in styles.css), and unmounting it drops every live
   * subscription for as long as someone is rearranging the dashboard.
   */
  set preview(value: boolean) {
    const next = Boolean(value);
    if (next === this.#preview) return;
    this.#preview = next;
    this.toggleAttribute('data-preview', next);
    this.#render();
  }

  get preview(): boolean {
    return this.#preview;
  }

  set editMode(value: boolean) {
    this.preview = value;
  }

  set narrow(_value: boolean) {
    /* the layout is responsive on its own */
  }

  set route(_value: unknown) {
    /* single-view panel */
  }

  connectedCallback(): void {
    if (this.getAttribute('fonts') !== 'off') ensureFonts();
    if (this.#mode() !== 'panel') void this.#start();
    ensureNoOuterScroll(this);
    this.addEventListener('touchstart', this.#onTouchStart, { passive: true });
    this.addEventListener('touchmove', this.#onTouchMove, { passive: false });
    this.addEventListener('touchend', this.#onTouchEnd, { passive: true });
    this.addEventListener('touchcancel', this.#onTouchEnd, { passive: true });
  }

  disconnectedCallback(): void {
    this.removeEventListener('touchstart', this.#onTouchStart);
    this.removeEventListener('touchmove', this.#onTouchMove);
    this.removeEventListener('touchend', this.#onTouchEnd);
    this.removeEventListener('touchcancel', this.#onTouchEnd);
    this.#root?.unmount();
    this.#root = null;
    this.#mountPoint = null;
  }

  /*
   * The HA companion app hosts this panel in a WKWebView. `.app` sets
   * `overflow: hidden` so only `.scroll`/`.view`/`.sheet__panel` are meant to
   * move, but once one of those hits its own scroll edge, the same drag can
   * hand off to WKWebView's native page-level bounce instead of stopping —
   * `overscroll-behavior: contain` doesn't reliably stop that hand-off in this
   * host. That drags everything in normal flow (the status pill, the section
   * head) out from under the fixed header. This is the standard fix: block
   * the browser's default pan for a touch unless it started inside one of our
   * own scrollers and that scroller still has room to move in that direction.
   *
   * The companion app also opens its sidebar menu via a native left-edge
   * swipe, which relies on the WebView seeing that gesture's touchmove go
   * un-prevented. So the axis is locked from the first few pixels of travel:
   * once a drag reads as horizontal, it's left alone for the rest of the
   * gesture and only a vertical drag is ever considered for the bounce fix.
   */
  #onTouchStart = (event: TouchEvent): void => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined;
    this.#lastTouchY = touch?.clientY ?? null;
    this.#touchStartX = touch?.clientX ?? null;
    this.#touchStartY = touch?.clientY ?? null;
    this.#touchAxis = null;
  };

  #onTouchMove = (event: TouchEvent): void => {
    // The edit-mode label is a plain card in HA's own scrolling page.
    if (this.#preview) return;
    const touch = event.touches.length === 1 ? event.touches[0] : undefined;
    if (!touch || this.#lastTouchY === null || this.#touchStartX === null || this.#touchStartY === null) return;
    const y = touch.clientY;
    const draggingDown = y > this.#lastTouchY;
    this.#lastTouchY = y;

    if (this.#touchAxis === null) {
      const dx = touch.clientX - this.#touchStartX;
      const dy = y - this.#touchStartY;
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      this.#touchAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (this.#touchAxis === 'x') return;

    const scroller = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          (node.classList.contains('scroll') ||
            node.classList.contains('view') ||
            node.classList.contains('sheet__panel')),
      );

    if (!scroller) {
      event.preventDefault();
      return;
    }

    const atTop = scroller.scrollTop <= 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    if ((atTop && draggingDown) || (atBottom && !draggingDown)) {
      event.preventDefault();
    }
  };

  #onTouchEnd = (): void => {
    this.#lastTouchY = null;
    this.#touchStartX = null;
    this.#touchStartY = null;
    this.#touchAxis = null;
  };

  #mode(): Mode {
    const attribute = this.getAttribute('mode');
    if (attribute === 'standalone' || attribute === 'mock') return attribute;
    return 'panel';
  }

  #ensureShadow(): HTMLDivElement {
    if (this.#mountPoint) return this.#mountPoint;
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    const mount = document.createElement('div');
    mount.className = 'root';
    shadow.replaceChildren(style, mount);
    this.#mountPoint = mount;
    return mount;
  }

  async #start(): Promise<void> {
    if (this.#backend || this.#starting) return;
    this.#starting = true;

    const mount = this.#ensureShadow();
    const root = this.#root ?? createRoot(mount);
    this.#root = root;

    try {
      const mode = this.#mode();
      const backend =
        mode === 'mock'
          ? mockBackend()
          : this.#hass
            ? panelBackend(
                () => this.#hass!,
                (cb) => {
                  this.#darkModeListeners.add(cb);
                  return () => this.#darkModeListeners.delete(cb);
                },
              )
            : await standaloneBackend();

      this.#backend = backend;
      this.#render();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      root.render(<div className="centered">Verbinden mislukt — {detail}</div>);
    } finally {
      this.#starting = false;
    }
  }

  /** The app, or — while Lovelace is in edit mode — the label that stands in for it. */
  #render(): void {
    const root = this.#root;
    if (!root) return;
    if (this.#preview) {
      root.render(
        <div className="edit-label">
          <span className="edit-label__icon">
            <Icon name="home" size={22} />
          </span>
          <span className="edit-label__names">
            <span className="edit-label__name">HA Dashboard</span>
            <span className="edit-label__note">verborgen tijdens het bewerken</span>
          </span>
        </div>,
      );
      return;
    }
    const backend = this.#backend;
    if (!backend) return;
    root.render(
      <HassProvider
        backend={backend}
        initialEntities={readSnapshot() ?? undefined}
        yamlConfig={
          this.#panelConfig ?? (this.#mode() === 'mock' ? MOCK_CARD_CONFIG : undefined)
        }
      >
        <App />
      </HassProvider>,
    );
  }
}

if (!customElements.get('ha-dashboard-panel')) {
  customElements.define('ha-dashboard-panel', HaDashboardPanel);
}

/**
 * Lets the "+ Add card" picker find this by name instead of requiring the
 * YAML type to be typed by hand — Lovelace reads this array itself, no
 * registration call needed.
 */
declare global {
  interface Window {
    customCards?: { type: string; name: string; description: string }[];
  }
}
window.customCards ??= [];
window.customCards.push({
  type: 'ha-dashboard-panel',
  name: 'HA Dashboard',
  description: 'Het volledige mobile-first dashboard als één kaart, met een visuele editor voor kamers, media en energie.',
});
