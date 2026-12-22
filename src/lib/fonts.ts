/**
 * Google Fonts support — a curated catalog plus on-demand loading.
 *
 * Fonts are loaded by injecting a single combined css2 stylesheet `<link>`
 * (deduped), so previewing/using many families costs few requests. The picker
 * stores a bare family name (e.g. "Bebas Neue"); `cssFontFamily` turns it into
 * a quoted CSS value with a generic fallback.
 */

/** Curated, popular Google Fonts grouped loosely by use — good for card design. */
export const GOOGLE_FONTS: string[] = [
  // Sans
  'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Inter', 'Nunito',
  'Raleway', 'Work Sans', 'Oswald', 'Rubik', 'Kanit', 'Barlow', 'DM Sans',
  'Manrope', 'Josefin Sans', 'Quicksand', 'Archivo', 'Exo 2', 'Teko',
  // Serif
  'Merriweather', 'Playfair Display', 'Lora', 'PT Serif', 'Roboto Slab',
  'Crimson Text', 'EB Garamond', 'Bitter', 'Cormorant Garamond',
  'Libre Baskerville', 'Spectral', 'Cardo', 'Cinzel', 'Cinzel Decorative',
  // Display / fantasy — great for cards
  'Bebas Neue', 'Anton', 'Abril Fatface', 'Righteous', 'Bangers', 'Fredoka',
  'Alfa Slab One', 'Staatliches', 'Russo One', 'Bungee', 'Orbitron',
  'Audiowide', 'Monoton', 'Press Start 2P', 'MedievalSharp', 'UnifrakturCook',
  'Pirata One', 'Almendra', 'IM Fell English SC', 'IM Fell English', 'IM Fell DW Pica', 'Uncial Antiqua', 'Grenze Gotisch',
  // Handwriting
  'Dancing Script', 'Caveat', 'Shadows Into Light', 'Indie Flower', 'Satisfy',
  'Great Vibes', 'Sacramento', 'Kalam', 'Permanent Marker', 'Amatic SC',
  // Mono
  'Roboto Mono', 'Source Code Pro', 'JetBrains Mono', 'Fira Code',
  'IBM Plex Mono', 'Space Mono', 'Inconsolata',
];

const GOOGLE_FONTS_SET = new Set(GOOGLE_FONTS);
const loaded = new Set<string>();

/**
 * The styles to request for families that have real bold and italic faces. Without them the
 * css2 API serves only the regular face, and the browser fakes bold and italic (slanted,
 * smeared), which shows in PNG/PDF exports. css2 rejects a request for a style a family lacks,
 * so only families known to have every listed style are here; the rest get the default.
 */
const ITAL_BOLD = 'ital,wght@0,400;0,700;1,400;1,700';
export const FONT_STYLES: Record<string, string> = {
  Roboto: ITAL_BOLD, 'Open Sans': ITAL_BOLD, Lato: ITAL_BOLD, Montserrat: ITAL_BOLD, Poppins: ITAL_BOLD,
  Nunito: ITAL_BOLD, Raleway: ITAL_BOLD, 'Work Sans': ITAL_BOLD, Rubik: ITAL_BOLD, Kanit: ITAL_BOLD,
  Barlow: ITAL_BOLD, 'DM Sans': ITAL_BOLD, 'Josefin Sans': ITAL_BOLD, Archivo: ITAL_BOLD, 'Exo 2': ITAL_BOLD,
  Merriweather: ITAL_BOLD, 'Playfair Display': ITAL_BOLD, Lora: ITAL_BOLD, 'PT Serif': ITAL_BOLD,
  'Crimson Text': ITAL_BOLD, 'EB Garamond': ITAL_BOLD, 'Cormorant Garamond': ITAL_BOLD, Spectral: ITAL_BOLD,
  'Roboto Mono': ITAL_BOLD, 'Source Code Pro': ITAL_BOLD, 'JetBrains Mono': ITAL_BOLD, 'IBM Plex Mono': ITAL_BOLD,
  // Igino Marini's Fell types: a roman and an italic, one weight.
  'IM Fell English': 'ital@0;1', 'IM Fell DW Pica': 'ital@0;1',
  Cinzel: 'wght@400;700', Oswald: 'wght@400;700', Teko: 'wght@400;700', Bitter: 'wght@400;700',
};

export const familyParam = (family: string) =>
  'family=' + encodeURIComponent(family).replace(/%20/g, '+') + (FONT_STYLES[family] ? `:${FONT_STYLES[family]}` : '');

const pending = new Map<string, Promise<void>>();

/**
 * Inject a combined stylesheet for any not-yet-loaded known Google families. Resolves when
 * the stylesheets for `families` have loaded (or failed), so a renderer can wait for them
 * before asking `document.fonts` for a face: asked too early, it finds none and the first
 * cards rasterise in the fallback font.
 */
export const loadGoogleFonts = (families: Array<string | undefined>): Promise<void> => {
  if (typeof document === 'undefined') return Promise.resolve();
  const wanted = families.filter((f): f is string => !!f && GOOGLE_FONTS_SET.has(f));
  const fresh = Array.from(new Set(wanted.filter((f) => !loaded.has(f))));
  if (fresh.length) {
    fresh.forEach((f) => loaded.add(f));
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    // crossorigin makes the stylesheet's cssRules readable so html-to-image can
    // embed the fonts when rasterising to PNG/PDF.
    link.crossOrigin = 'anonymous';
    link.href = `https://fonts.googleapis.com/css2?${fresh.map(familyParam).join('&')}&display=swap`;
    const ready = new Promise<void>((resolve) => { link.onload = () => resolve(); link.onerror = () => resolve(); });
    fresh.forEach((f) => pending.set(f, ready));
    document.head.appendChild(link);
  }
  return Promise.all(wanted.map((f) => pending.get(f) ?? Promise.resolve())).then(() => undefined);
};

/** Load the whole catalog (used by the picker for live previews). */
export const loadAllGoogleFonts = (): void => { void loadGoogleFonts(GOOGLE_FONTS); };

/** css2 stylesheet href for the known Google families in `families`, or null. */
export const googleFontsHref = (families: Array<string | undefined>): string | null => {
  const fams = Array.from(
    new Set(families.filter((f): f is string => !!f && GOOGLE_FONTS_SET.has(f))),
  );
  if (!fams.length) return null;
  return `https://fonts.googleapis.com/css2?${fams.map(familyParam).join('&')}&display=swap`;
};

/** A bare family name → quoted CSS value + fallback. Legacy comma values pass through. */
export const cssFontFamily = (family?: string): string => {
  if (!family) return '';
  if (family.includes(',')) return family;
  return `'${family}', sans-serif`;
};
