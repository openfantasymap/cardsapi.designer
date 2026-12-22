import { describe, it, expect } from 'vitest';
import { parseCsv, csvToRecords } from '@/lib/csv';

describe('parseCsv', () => {
  it('keeps commas inside quoted fields', () => {
    expect(parseCsv('title,maker\n"Cup, with cover","Meissen Porcelain Manufactory, c. 1737"\n')).toEqual([
      ['title', 'maker'],
      ['Cup, with cover', 'Meissen Porcelain Manufactory, c. 1737'],
    ]);
  });
  it('handles doubled quotes, CRLF, embedded newlines and a BOM', () => {
    const text = '﻿a,b\r\n"say ""hi""","line one\nline two"\r\nx,\r\n';
    expect(parseCsv(text)).toEqual([['a', 'b'], ['say "hi"', 'line one\nline two'], ['x', '']]);
  });
  it('parses a last line without a newline', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('csvToRecords', () => {
  it('maps rows to the header, padding short rows and skipping blank lines', () => {
    const { headers, records } = csvToRecords('name, price\n"Vase, blue",3\n\nCup\n');
    expect(headers).toEqual(['name', 'price']);
    expect(records).toEqual([{ name: 'Vase, blue', price: '3' }, { name: 'Cup', price: '' }]);
  });
});
