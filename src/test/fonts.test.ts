import { describe, it, expect } from 'vitest';
import { familyParam, googleFontsHref } from '@/lib/fonts';

describe('Google Fonts requests', () => {
  it('asks for real bold and italic faces where the family has them', () => {
    expect(familyParam('EB Garamond')).toBe('family=EB+Garamond:ital,wght@0,400;0,700;1,400;1,700');
    expect(familyParam('IM Fell English')).toBe('family=IM+Fell+English:ital@0;1');
  });
  it('requests single-style families plainly (css2 rejects styles a family lacks)', () => {
    expect(familyParam('IM Fell English SC')).toBe('family=IM+Fell+English+SC');
  });
  it('builds one stylesheet URL for several families', () => {
    expect(googleFontsHref(['EB Garamond', 'IM Fell English SC', 'Not A Font'])).toBe(
      'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,700;1,400;1,700&family=IM+Fell+English+SC&display=swap',
    );
  });
});
