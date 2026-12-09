/**
 * Turns the recipe sheet on screen into an A4 PDF in the browser, so it can be shared as a file
 * (LINE, mail…) without the print dialog. The browser draws the sheet itself (an SVG
 * foreignObject drawn onto a canvas), so Thai is shaped exactly as on screen; PDF libraries
 * don't shape Thai correctly. Pages are JPEG images, plus the recipe code as invisible text so
 * the PDF still imports exactly under Recipes → Import.
 */

const PX_PER_MM = 96 / 25.4;
const PT_PER_MM = 72 / 25.4;
const PAGE_W_MM = 210;
const PAGE_H_MM = 297;
const MARGIN_MM = 12;
const CONTENT_W = (PAGE_W_MM - 2 * MARGIN_MM) * PX_PER_MM;
const CONTENT_H = (PAGE_H_MM - 2 * MARGIN_MM) * PX_PER_MM;
// ~240 dpi: sharp text, and each page canvas stays well under phone canvas limits.
const SCALE = 2.5;

const URL_RE = /url\(\s*(["']?)([^"')]+)\1\s*\)/g;

/** The page's CSS with print styles switched on and every url() made absolute. */
function pageCss() {
  let css = "";
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // Cross-origin stylesheet: unreadable, and not ours.
    }
    const base = sheet.href ?? document.baseURI;
    for (const rule of Array.from(rules)) {
      css += rule.cssText.replace(URL_RE, (all, _q, u: string) => (u.startsWith("data:") ? all : `url("${new URL(u, base).href}")`)) + "\n";
    }
  }
  return css.replace(/@media\s+print\b/g, "@media all");
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** An SVG drawn as an image can't load anything, so fonts go in as data URLs. */
async function inlineFonts(css: string) {
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  const urls = new Set(faces.flatMap((f) => [...f.matchAll(URL_RE)].map((m) => m[2]).filter((u) => !u.startsWith("data:"))));
  const inlined = new Map<string, string>();
  await Promise.all(
    [...urls].map(async (u) => {
      try {
        const res = await fetch(u);
        if (res.ok) inlined.set(u, await dataUrl(await res.blob()));
      } catch {
        // Falls back to the next font in the stack.
      }
    }),
  );
  return css.replace(/@font-face\s*\{[^}]*\}/g, (face) =>
    face.replace(URL_RE, (all, _q, u: string) => (inlined.has(u) ? `url("${inlined.get(u)}")` : all)),
  );
}

type Interval = [top: number, bottom: number];

/** Where a page may end: never through a row, line of text or block that avoids breaks. */
function blockIntervals(root: HTMLElement): Interval[] {
  const origin = root.getBoundingClientRect().top;
  const view = root.ownerDocument.defaultView!;
  const out: Interval[] = [];
  const headings: Interval[] = [];
  for (const el of Array.from(root.querySelectorAll("*"))) {
    const style = view.getComputedStyle(el);
    const atomic =
      ["TR", "LI", "P", "H1", "H2", "H3", "DT", "DD", "FOOTER", "IMG", "svg"].includes(el.tagName) ||
      el.parentElement?.tagName === "DL" ||
      style.breakInside === "avoid" ||
      // A box with a frame shouldn't be cut through.
      (parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderBottomWidth) > 0) ||
      (el.childElementCount === 0 && (el.textContent ?? "").trim() !== "");
    if (!atomic) continue;
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    (/^H[1-3]$/.test(el.tagName) ? headings : out).push([r.top - origin, r.bottom - origin]);
  }
  // Keep each heading with the first line after it.
  for (const [top, bottom] of headings) {
    const next = out.filter(([t]) => t >= bottom - 1).reduce((min, [, b]) => Math.min(min, b), Infinity);
    out.push([top, Number.isFinite(next) ? next : bottom]);
  }
  return out;
}

function pageRanges(intervals: Interval[], total: number): Interval[] {
  const usable = intervals.filter(([t, b]) => b - t < CONTENT_H * 0.9);
  const pages: Interval[] = [];
  let start = 0;
  while (total - start > CONTENT_H + 1) {
    const limit = start + CONTENT_H;
    const candidates = [...new Set(intervals.flat())].filter((y) => y > start + CONTENT_H * 0.3 && y <= limit).sort((a, b) => b - a);
    const end = candidates.find((y) => !usable.some(([t, b]) => t < y - 0.5 && b > y + 0.5)) ?? limit;
    pages.push([start, end]);
    start = end;
  }
  pages.push([start, total]);
  return pages;
}

/** Lays the sheet out at A4 print width in a hidden frame, with print styles applied. */
async function layOut(sheet: HTMLElement, css: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // As wide as the SVG image will be, so width media queries match there too.
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${Math.round(CONTENT_W * SCALE)}px;height:800px;border:0;visibility:hidden`;
  // A doctype, or the frame lays out in quirks mode (tables don't inherit font sizes there).
  frame.srcdoc = "<!DOCTYPE html><html><head></head><body></body></html>";
  await new Promise((resolve) => {
    frame.onload = resolve;
    document.body.appendChild(frame);
  });
  const doc = frame.contentDocument!;
  const style = doc.createElement("style");
  style.textContent = css;
  doc.head.appendChild(style);
  doc.body.style.margin = "0";
  const wrap = doc.createElement("div");
  // The app's font variables live on <html>; carry them, minus layout classes.
  wrap.className = [...document.documentElement.classList].filter((c) => c !== "h-full").join(" ") + " font-sans";
  wrap.style.cssText = `width:${CONTENT_W}px;line-height:1.5;background:#fff;color-scheme:light;-webkit-text-size-adjust:100%`;
  wrap.innerHTML = sheet.outerHTML;
  doc.body.appendChild(wrap);
  void wrap.offsetHeight;
  await doc.fonts.ready;
  return { frame, wrap };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't draw the recipe sheet"));
    img.src = src;
  });
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function drawPage(markup: string, total: number, [top, bottom]: Interval) {
  const w = Math.round(CONTENT_W * SCALE);
  const h = Math.round((bottom - top) * SCALE);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 ${top} ${CONTENT_W} ${bottom - top}">` +
    `<foreignObject x="0" y="0" width="${CONTENT_W}" height="${total}">${markup}</foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  // Safari can paint an SVG image before its fonts are ready; the second draw has them.
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    if (i === 0) await pause(120);
  }
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error("Couldn't draw the recipe sheet");
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), w, h, heightPx: bottom - top };
}

// ---- A minimal PDF writer: one JPEG per A4 page ----

type PdfPage = { jpeg: Uint8Array; w: number; h: number; heightPx: number };

/** A PDF text string; anything beyond ASCII as UTF-16BE hex. */
function pdfString(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, "\\$&")})`;
  let hex = "FEFF";
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, "0");
  return `<${hex}>`;
}

export function buildPdf(pages: PdfPage[], title: string, hiddenText: string | null) {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? enc.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, ...parts: (string | Uint8Array)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    parts.forEach(push);
    push("\nendobj\n");
  };

  const pageW = PAGE_W_MM * PT_PER_MM;
  const pageH = PAGE_H_MM * PT_PER_MM;
  const margin = MARGIN_MM * PT_PER_MM;
  const drawW = (PAGE_W_MM - 2 * MARGIN_MM) * PT_PER_MM;
  // Objects: 1 catalog, 2 pages, 3 font, 4 info, then page / contents / image for each page.
  const pageIds = pages.map((_, i) => 5 + i * 3);

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  object(4, `<< /Title ${pdfString(title)} /Producer (Brewing Journal) >>`);

  pages.forEach((p, i) => {
    const id = pageIds[i];
    const drawH = p.heightPx / PX_PER_MM * PT_PER_MM;
    let content = `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${margin.toFixed(2)} ${(pageH - margin - drawH).toFixed(2)} cm /Im0 Do Q`;
    if (hiddenText && i === pages.length - 1) {
      // Invisible (render mode 3), one short line each, so pdf.js reads it back in order.
      const lines = hiddenText.match(/.{1,100}/g) ?? [];
      content += `\nBT 3 Tr /F1 4 Tf 8 TL ${margin.toFixed(2)} ${(8 + lines.length * 8).toFixed(2)} Td\n`;
      content += lines.map((l) => `${pdfString(l)} Tj T*`).join("\n") + "\nET";
    }
    const stream = enc.encode(content);
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
        `/Resources << /XObject << /Im0 ${id + 2} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`,
    );
    object(id + 1, `<< /Length ${stream.length} >>\nstream\n`, stream, "\nendstream");
    object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      "\nendstream",
    );
  });

  const count = 5 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

/** The recipe sheet currently on screen, as an A4 PDF file. */
export async function sheetPdf(sheet: HTMLElement, fileName: string, title: string) {
  const css = pageCss();
  const [fontCss, { frame, wrap }] = await Promise.all([inlineFonts(css), layOut(sheet, css)]);
  try {
    const total = Math.ceil(wrap.getBoundingClientRect().height);
    const ranges = pageRanges(blockIntervals(wrap), total);
    const clone = wrap.cloneNode(true) as HTMLElement;
    const style = frame.contentDocument!.createElement("style");
    style.textContent = fontCss;
    clone.prepend(style);
    const markup = new XMLSerializer().serializeToString(clone);
    const pages: PdfPage[] = [];
    for (const range of ranges) pages.push(await drawPage(markup, total, range));
    const code = sheet.querySelector("[data-recipe-code]")?.textContent?.trim() || null;
    return new File([buildPdf(pages, title, code)], fileName, { type: "application/pdf" });
  } finally {
    frame.remove();
  }
}
