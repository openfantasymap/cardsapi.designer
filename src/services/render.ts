/**
 * Local, client-side rendering of cards to PNG and PDF — no server, no print
 * dialog. Each card face is built from the shared `cardInnerHtml` markup into an
 * offscreen node, rasterised with html-to-image, then either downloaded as PNG
 * (single) / a ZIP of PNGs (many), or laid out into a print-and-play PDF — cards
 * at their true physical size, gridded on pages with a cutting gutter + crop marks.
 *
 * Uploaded/data-URL images rasterise cleanly. Images referenced by an external
 * cross-origin URL without CORS may taint the canvas and fail to render.
 */

import { toPng, toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { CardProject, CardTemplate, CardRow } from '@/types/card';
import { cardInnerHtml } from '@/services/cardFiles';
import { CARD_DPI } from '@/lib/cardSizes';
import { loadGoogleFonts } from '@/lib/fonts';
import { loadStylesheets, templateHasIcons, iconCssUrls, MANA_CSS } from '@/lib/icons';
import { usesManaTokens } from '@/lib/mana';

const PROXY_BASE = (import.meta.env.VITE_CARDFORGE_API_URL || '').replace(/\/+$/, '');
const proxied = (url: string) => `${PROXY_BASE}/proxy/image?url=${encodeURIComponent(url)}`;
const isExternal = (url: string) => /^https?:\/\//i.test(url) && (!PROXY_BASE || !url.startsWith(PROXY_BASE));

/** Route cross-origin <img>/background images through the proxy so the canvas
 *  doesn't taint when rasterising. No-op if the proxy isn't configured. */
const proxifyImages = (host: HTMLElement) => {
  if (!PROXY_BASE) return;
  host.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (isExternal(src)) {
      img.crossOrigin = 'anonymous';
      img.setAttribute('src', proxied(src));
    }
  });
  const stage = host.firstElementChild as HTMLElement | null;
  const bg = stage?.style.backgroundImage;
  if (stage && bg) {
    const m = bg.match(/url\(["']?(https?:[^"')]+)["']?\)/i);
    if (m && isExternal(m[1])) stage.style.backgroundImage = `url("${proxied(m[1])}")`;
  }
};

interface Face {
  label: string;
  template: CardTemplate;
  row: CardRow;
}

/** Every face to render: each row's front, plus its back when one is defined. */
const collectFaces = (project: CardProject): Face[] => {
  const faces: Face[] = [];
  for (const sheet of project.sheets) {
    const folder = sheet.name.replace(/\s+/g, '_');
    const back = sheet.backTemplate ?? project.back;
    const rows = sheet.rows.length ? sheet.rows : [{}];
    rows.forEach((row, i) => {
      faces.push({ label: `${folder}_${i + 1}`, template: sheet.template, row });
      if (back) faces.push({ label: `${folder}_${i + 1}_back`, template: back, row });
    });
  }
  return faces;
};

export interface RasterOptions {
  /** 'png' (lossless, large) or 'jpeg' (a tenth of the size; the default for PDFs). */
  format?: 'png' | 'jpeg';
  /** JPEG quality, 0–1. Default 0.92. */
  quality?: number;
  /** Bleed in card px on every side: the template's background is extended past the trim. */
  bleedPx?: number;
}

/** Rasterise one face to a PNG (or JPEG) data URL via an offscreen node. */
const renderFaceToPng = async (face: Face, assets?: Record<string, string>, ro: RasterOptions = {}): Promise<string> => {
  const families = face.template.elements.map((el) => el.style.fontFamily).filter((f): f is string => !!f);
  const fontsReady = loadGoogleFonts(families);

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;pointer-events:none;';
  const b = Math.max(0, ro.bleedPx ?? 0);
  if (b > 0) {
    // Bleed: the template's own background (colour and image, cover) drawn on a box larger
    // than the card by `b` on every side, with the card on top at its true position.
    const t = face.template;
    const bgRaw = t.backgroundImage;
    const bgSrc = (bgRaw && assets?.[bgRaw]) || bgRaw;
    const bg = bgSrc ? `background-image:url('${bgSrc}');background-size:cover;background-position:center;` : '';
    host.innerHTML =
      `<div style="position:relative;width:${t.width + 2 * b}px;height:${t.height + 2 * b}px;background-color:${t.backgroundColor};${bg}overflow:hidden;">` +
      `<div style="position:absolute;left:${b}px;top:${b}px;">${cardInnerHtml(t, face.row, assets)}</div></div>`;
  } else {
    host.innerHTML = cardInnerHtml(face.template, face.row, assets);
  }
  proxifyImages(host);
  const node = host.firstElementChild as HTMLElement;
  document.body.appendChild(host);
  try {
    await fontsReady;
    if (document.fonts) {
      // Load every face the card uses (bold and italic too), so none is synthesised.
      const faces = new Set(
        face.template.elements
          .filter((el) => el.style.fontFamily)
          .flatMap((el) => [
            `${el.style.fontStyle === 'italic' ? 'italic ' : ''}${el.style.fontWeight || 'normal'} 16px '${el.style.fontFamily}'`,
            `normal bold 16px '${el.style.fontFamily}'`, // <b> inside text
          ]),
      );
      await Promise.all([...families.map((f) => `16px '${f}'`), ...faces].map((f) => document.fonts.load(f).catch(() => undefined)));
      await document.fonts.ready;
    }
    const opts = {
      pixelRatio: 2, cacheBust: true, width: face.template.width + 2 * b, height: face.template.height + 2 * b,
      quality: ro.quality ?? 0.92, backgroundColor: face.template.backgroundColor,
    };
    const raster = ro.format === 'jpeg' ? toJpeg : toPng;
    try {
      return await raster(node, opts);
    } catch (err) {
      // Most failures come from embedding web fonts (cross-origin CSS). Retry
      // once without font embedding so the export still succeeds.
      try {
        return await raster(node, { ...opts, skipFonts: true });
      } catch {
        throw new Error(
          `Could not render a card to image. External image URLs must allow CORS — prefer uploaded images. (${(err as Error)?.message || err})`,
        );
      }
    }
  } finally {
    document.body.removeChild(host);
  }
};

const safeName = (s: string) => s.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '');

/** Export PNGs: a single file for one face, otherwise a ZIP of all faces. */
export const exportProjectImages = async (project: CardProject) => {
  const faces = collectFaces(project);
  if (!faces.length) throw new Error('Nothing to render — add a card first.');
  if (faces.some((f) => templateHasIcons(f.template))) loadStylesheets(iconCssUrls(project.iconStylesheets));
  if (faces.some((f) => usesManaTokens(f.template, [f.row]))) loadStylesheets([MANA_CSS]);
  const base = safeName(project.name) || 'cards';

  if (faces.length === 1) {
    saveAs(await renderFaceToPng(faces[0], project.assets), `${base}.png`);
    return;
  }
  const zip = new JSZip();
  for (const face of faces) {
    const png = await renderFaceToPng(face, project.assets);
    zip.file(`${safeName(face.label)}.png`, png.split(',')[1], { base64: true });
  }
  saveAs(await zip.generateAsync({ type: 'blob' }), `${base}_images.zip`);
};

const MM_PER_IN = 25.4;
/** Printable page dimensions (portrait) in mm. */
const PAGE_MM: Record<'a4' | 'letter', [number, number]> = {
  a4: [210, 297],
  letter: [215.9, 279.4],
};

export interface PrintSheetOptions {
  /** Paper size for the sheets. Default 'a4'. */
  pageSize?: 'a4' | 'letter';
  /** Gap between cards, in mm, for cutting. Default 3. */
  gutterMm?: number;
  /** Page margin, in mm. Default 6 (fits 3×3 poker cards on A4). */
  marginMm?: number;
  /** Draw corner crop marks around each card. Default true. */
  cropMarks?: boolean;
  /** Embed faces as 'jpeg' (default: a tenth of PNG's size) or 'png'. */
  imageFormat?: 'png' | 'jpeg';
  /** Bleed printed round each card, in mm (the background runs on; 0 = none). Default 0. */
  bleedMm?: number;
  /** Put backs on their own pages, after each page of fronts, mirrored left to right so
   *  that a long-edge duplex print lands each back on its front. Default false. */
  duplexBacks?: boolean;
}

export interface GridLayout {
  cols: number;
  rows: number;
  /** Top-left of the first card's trim, mm. */
  x0: number;
  y0: number;
  /** Distance between two cards' trims, mm (card size plus gutter). */
  stepX: number;
  stepY: number;
}

/**
 * How many cards of `w` x `h` mm fit on a page (with `gutter` between them and at least
 * `margin` round the outside), and where: the grid is centred on the page, so the left and
 * right margins are equal and a duplex back page, mirrored, lines up with its front.
 */
export const layoutGrid = (pageW: number, pageH: number, w: number, h: number, gutter: number, margin: number): GridLayout => {
  const fit = (avail: number, size: number) => Math.max(1, Math.floor((avail + gutter + 1e-6) / (size + gutter)));
  const cols = fit(pageW - 2 * margin, w);
  const rows = fit(pageH - 2 * margin, h);
  const gridW = cols * w + (cols - 1) * gutter;
  const gridH = rows * h + (rows - 1) * gutter;
  return { cols, rows, x0: (pageW - gridW) / 2, y0: (pageH - gridH) / 2, stepX: w + gutter, stepY: h + gutter };
};

/** The x of a card's trim on a back page: columns mirrored for a long-edge flip. */
export const mirroredX = (g: GridLayout, col: number) => g.x0 + (g.cols - 1 - col) * g.stepX;

/** Card px → mm at the app's print convention (150 dpi). */
const pxToMm = (px: number) => (px / CARD_DPI) * MM_PER_IN;

/** Corner crop marks (short ticks extending outward from each corner). */
const drawCropMarks = (pdf: jsPDF, x: number, y: number, w: number, h: number, len: number) => {
  pdf.setDrawColor(140);
  pdf.setLineWidth(0.1);
  const corners: [number, number, number, number][] = [
    // [horizontal tick], then [vertical tick] per corner
    [x - len, y, x, y], [x, y - len, x, y],                       // top-left
    [x + w, y, x + w + len, y], [x + w, y - len, x + w, y],       // top-right
    [x - len, y + h, x, y + h], [x, y + h, x, y + h + len],       // bottom-left
    [x + w, y + h, x + w + len, y + h], [x + w, y + h, x + w, y + h + len], // bottom-right
  ];
  for (const [x1, y1, x2, y2] of corners) pdf.line(x1, y1, x2, y2);
};

/**
 * Export a print-and-play PDF: every card face laid out at its true physical
 * size (px ÷ 150 dpi → inches) on printable pages, with a cutting gutter and
 * optional corner crop marks. Cards flow left-to-right and wrap onto new rows /
 * pages; mixed card sizes are shelf-packed by row height.
 */
export const exportProjectPdf = async (project: CardProject, options: PrintSheetOptions = {}) => {
  const faces = collectFaces(project);
  if (!faces.length) throw new Error('Nothing to render — add a card first.');
  if (faces.some((f) => templateHasIcons(f.template))) loadStylesheets(iconCssUrls(project.iconStylesheets));
  if (faces.some((f) => usesManaTokens(f.template, [f.row]))) loadStylesheets([MANA_CSS]);

  const pageSize = options.pageSize ?? 'a4';
  const margin = options.marginMm ?? 6;
  const gutter = options.gutterMm ?? 3;
  const cropMarks = options.cropMarks ?? true;
  const format = options.imageFormat ?? 'jpeg';
  const bleed = Math.max(0, options.bleedMm ?? 0);
  const bleedPx = (bleed / MM_PER_IN) * CARD_DPI;
  const [pageW, pageH] = PAGE_MM[pageSize];
  const markLen = Math.max(0, Math.min(3, gutter / 2 + bleed, margin));
  const pdfFormat = format === 'jpeg' ? 'JPEG' : 'PNG';

  const pdf = new jsPDF({ unit: 'mm', format: pageSize, orientation: 'portrait' });
  let first = true;
  const newPage = () => { if (!first) pdf.addPage(pageSize, 'portrait'); first = false; };
  // The same face rendered twice (e.g. a deck's shared back) is embedded once: jsPDF reuses
  // an image given the same alias.
  const cache = new Map<string, string>();
  const raster = async (face: Face) => {
    const key = JSON.stringify([face.template.id, face.template.elements.length, face.row]);
    if (!cache.has(key)) cache.set(key, await renderFaceToPng(face, project.assets, { format, bleedPx }));
    return { data: cache.get(key) as string, alias: `f${[...cache.keys()].indexOf(key)}` };
  };
  const place = async (face: Face, x: number, y: number, w: number, h: number) => {
    const { data, alias } = await raster(face);
    pdf.addImage(data, pdfFormat, x - bleed, y - bleed, w + 2 * bleed, h + 2 * bleed, alias, 'FAST');
    if (cropMarks && markLen > 0) drawCropMarks(pdf, x, y, w, h, markLen);
  };

  // Every face the same size (the usual case): a centred grid, optionally with duplex backs.
  const sizes = new Set(faces.map((f) => `${f.template.width}x${f.template.height}`));
  if (sizes.size === 1) {
    const w = pxToMm(faces[0].template.width);
    const h = pxToMm(faces[0].template.height);
    const g = layoutGrid(pageW, pageH, w, h, gutter + 2 * bleed, margin);
    const per = g.cols * g.rows;
    const fronts = options.duplexBacks ? faces.filter((f) => !f.label.endsWith('_back')) : faces;
    const backOf = (f: Face) => faces.find((b) => b.label === `${f.label}_back`);
    for (let p = 0; p * per < fronts.length; p++) {
      const chunk = fronts.slice(p * per, p * per + per);
      newPage();
      for (let i = 0; i < chunk.length; i++) {
        const c = i % g.cols, r = Math.floor(i / g.cols);
        await place(chunk[i], g.x0 + bleed + c * g.stepX, g.y0 + bleed + r * g.stepY, w, h);
      }
      if (options.duplexBacks && chunk.some(backOf)) {
        newPage();
        for (let i = 0; i < chunk.length; i++) {
          const back = backOf(chunk[i]);
          if (!back) continue;
          const c = i % g.cols, r = Math.floor(i / g.cols);
          await place(back, mirroredX(g, c) + bleed, g.y0 + bleed + r * g.stepY, w, h);
        }
      }
    }
    pdf.save(`${safeName(project.name) || 'cards'}.pdf`);
    return;
  }

  // Mixed card sizes: shelf-pack row by row, as before.
  const usableRight = pageW - margin;
  const usableBottom = pageH - margin;
  let x = margin;
  let y = margin;
  let rowMaxH = 0;
  let pageHasContent = false;
  newPage();
  for (const face of faces) {
    const w = pxToMm(face.template.width) + 2 * bleed;
    const h = pxToMm(face.template.height) + 2 * bleed;
    if (x > margin && x + w > usableRight + 0.01) { x = margin; y += rowMaxH + gutter; rowMaxH = 0; }
    if (pageHasContent && y + h > usableBottom + 0.01) { newPage(); x = margin; y = margin; rowMaxH = 0; pageHasContent = false; }
    await place(face, x + bleed, y + bleed, w - 2 * bleed, h - 2 * bleed);
    pageHasContent = true;
    x += w + gutter;
    rowMaxH = Math.max(rowMaxH, h);
  }
  pdf.save(`${safeName(project.name) || 'cards'}.pdf`);
};

