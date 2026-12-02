import type { Page } from '@playwright/test';

/**
 * Text on the page that something cuts off: letters whose ink crosses the edge of a box that clips
 * (`overflow: hidden/clip`, e.g. a tail of g or y under a tight line-height), text running out of
 * the right of one, text running over the stroke of a ring it sits in, an ellipsis, or a line clamp
 * that is hiding lines. Each is "screen: what, text".
 *
 * Ink is measured, not guessed: canvas `measureText` gives the font's box and the text's own ascent
 * and descent, laid over the text's real line boxes (`Range.getClientRects`).
 */
export function clippedText(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const found: string[] = [];
    const ctx = document.createElement('canvas').getContext('2d')!;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    // Every visible line's ink, to find text that runs into other text.
    const inks: { what: string; layer: Element | null; top: number; left: number; bottom: number; right: number }[] = [];
    // The fixed or sticky bar a piece of text rides in, or null for the page itself.
    const layerOf = (el: Element) => {
      for (let a: Element | null = el; a; a = a.parentElement) if (/fixed|sticky/.test(getComputedStyle(a).position)) return a;
      return null;
    };
    const clips = (el: Element) => {
      const boxes: { top: number; left: number; bottom: number; right: number; x: boolean; y: boolean }[] = [];
      for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
        const { overflowX: ox, overflowY: oy } = getComputedStyle(a);
        if (/auto|scroll/.test(ox + oy)) continue; // a scroller, not a clip
        if (!/hidden|clip/.test(ox + oy)) continue;
        const r = a.getBoundingClientRect();
        const top = r.top + a.clientTop;
        const left = r.left + a.clientLeft;
        if (a.clientWidth <= 2 || a.clientHeight <= 2) continue; // visually hidden text
        boxes.push({ top, left, bottom: top + a.clientHeight, right: left + a.clientWidth, x: ox !== 'visible', y: oy !== 'visible' });
      }
      return boxes;
    };
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const text = (node.textContent ?? '').trim();
      const el = node.parentElement;
      if (!text || !el) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!lines.length) continue;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const m = ctx.measureText(text);
      const what = `${text.slice(0, 50)} (${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 4).join('.')})`;
      const layer = layerOf(el);
      // Text kept only for a screen reader sits in a box clipped to a pixel: it is not on the screen.
      const unseen = () => {
        for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
          const r = a.getBoundingClientRect();
          if ((r.width <= 2 || r.height <= 2) && /hidden|clip/.test(getComputedStyle(a).overflow)) return true;
        }
        return false;
      };
      if (cs.opacity !== '0' && !el.closest('[aria-hidden="true"] svg') && !unseen())
        for (const r of lines) {
          if (r.width <= 2 || r.height <= 2) continue;
          // Only the part a scroll box or clip still shows: a list scrolled under a sheet's footer is not on screen.
          let [left, right, top, bottom] = [r.left, r.right, r.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent, r.bottom - m.fontBoundingBoxDescent + m.actualBoundingBoxDescent];
          for (let a: Element | null = el.parentElement; a && a !== document.body; a = a.parentElement) {
            if (!/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflow)) continue;
            const b = a.getBoundingClientRect();
            [left, right, top, bottom] = [Math.max(left, b.left), Math.min(right, b.right), Math.max(top, b.top), Math.min(bottom, b.bottom)];
          }
          if (right - left > 1 && bottom - top > 1) inks.push({ what, layer, left, right, top, bottom });
        }
      for (const box of clips(el)) {
        const cut = lines.find((r) => {
          const inkTop = r.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent;
          const inkBottom = r.bottom - m.fontBoundingBoxDescent + m.actualBoundingBoxDescent;
          const outside = inkTop >= box.bottom || inkBottom <= box.top; // a whole line hidden: the clamp check's job
          return (box.y && !outside && (inkBottom > box.bottom + 0.75 || inkTop < box.top - 0.75)) || (box.x && r.left < box.right && r.right > box.right + 0.75);
        });
        if (cut) {
          found.push(`cut: ${what}`);
          break;
        }
      }
      // Text inside a ring (`data-text-ring`: the share of the box's half-width free of the stroke)
      // must keep every corner of its ink inside that circle, or it runs over the stroke.
      const ring = el.closest('[data-text-ring]');
      if (ring) {
        const b = ring.getBoundingClientRect();
        const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
        const free = (b.width / 2) * Number(ring.getAttribute('data-text-ring'));
        const over = lines.some((r) => {
          const inkTop = r.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent;
          const inkBottom = r.bottom - m.fontBoundingBoxDescent + m.actualBoundingBoxDescent;
          // 3 px to spare: a phone's own font sets a little wider than the test browser's.
          return [r.left, r.right].some((x) => [inkTop, inkBottom].some((y) => Math.hypot(x - cx, y - cy) > free - 3));
        });
        if (over) found.push(`over its ring: ${what}`);
      }
      if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) found.push(`ellipsis: ${what}`);
      if (cs.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1) found.push(`clamped: ${what}`);
    }
    // Two pieces of text whose ink overlaps, like tab labels running together on a narrow screen.
    for (let i = 0; i < inks.length; i++)
      for (let j = i + 1; j < inks.length; j++) {
        const [a, b] = [inks[i]!, inks[j]!];
        // Content scrolls under a fixed bar, and one bar covers another, by design: only text in the same layer is compared.
        if (a.what === b.what || a.layer !== b.layer) continue;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) found.push(`runs into ${b.what}: ${a.what}`);
      }
    return [...new Set(found)];
  });
}
