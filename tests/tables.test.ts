import { describe, expect, it } from 'vitest';
import { billRequestText, parseTableNumber, sectionOfBill, sectionOfTable, tableLabel, typedGuestName } from '@/lib/tables';

describe('table names', () => {
  it('LT = Lower, UP = Upper, DT = Dastarkhan; others keep the old style', () => {
    expect([101, 107, 208, 301, 402, 7, 1102].map(n => tableLabel(n))).toEqual(['LT.1', 'LT.7', 'UP.8', 'DT.1', 'T4.2', 'T7', 'T11.2']);
    expect(tableLabel(null)).toBe('');
  });
  it('reads a typed name back to the same number', () => {
    [101, 208, 310].forEach(n => expect(parseTableNumber(tableLabel(n))).toBe(n));
    expect([' lt8 ', 'LT.8', 'Up 9', '1.8', '7', 'LT0', 'XT1', '150'].map(s => parseTableNumber(s))).toEqual([108, 108, 209, 108, 7, null, null, null]);
  });
  it('shows only a name that was typed', () => {
    expect(['Rahul ', 'Table LT1 Guest', 'Table LT.1 Guest', 'Table 1.2 Guest', '', null].map(n => typedGuestName(n))).toEqual(['Rahul', '', '', '', '', '']);
  });
  it('puts a bill in its section, also one made offline', () => {
    expect(sectionOfBill({ tableNumber: 101, customerName: 'Rahul' })).toBe('lower');
    expect(sectionOfBill({ tableNumber: 402 }, { 402: 'upper' })).toBe('upper');
    expect(['Offline bill · LT1', 'Offline bill · LT.1', 'Offline bill · T2.3', 'Offline · DT7', 'Offline bill · Parcel', 'Offline bill', 'Asha'].map(customerName =>
      sectionOfBill({ tableNumber: null, customerName }))).toEqual(['lower', 'lower', 'upper', 'dastarkhan', null, null, null]);
  });
  it('knows the section of a named table', () => {
    expect([101, 201, 301, 401, 7].map(n => sectionOfTable(n))).toEqual(['lower', 'upper', 'dastarkhan', null, null]);
  });
});

describe('Send for Bill message', () => {
  it('names the table, the guest and the captain', () => {
    expect(billRequestText({ tableNumber: 301, customerName: 'Rahul' }, 'Captain Arsil')).toBe('DT.1 · Rahul · Captain Arsil: please print the bill');
    expect(billRequestText({ tableNumber: 301, joinedTables: [302], customerName: 'Table DT.1 Guest' }, '')).toBe('DT.1 + DT.2: please print the bill');
  });
});
