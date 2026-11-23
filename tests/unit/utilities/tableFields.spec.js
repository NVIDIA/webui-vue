import { describe, it, expect } from 'vitest';
import { withoutEmptyColumns } from '@/utilities/tableFields';

const FIELDS = [
  { key: 'name' },
  { key: 'locationNumber' },
  { key: 'identifyLed' },
];

const keys = (fields) => fields.map((field) => field.key);

describe('withoutEmptyColumns', () => {
  it('drops a listed column that no item has a value for', () => {
    const items = [
      { name: 'System_0', locationNumber: undefined },
      { name: 'System_1', locationNumber: null },
      { name: 'System_2', locationNumber: '' },
    ];
    expect(keys(withoutEmptyColumns(FIELDS, items, ['locationNumber']))).toEqual(
      ['name', 'identifyLed'],
    );
  });

  it('keeps a listed column when any item has a value', () => {
    const items = [
      { name: 'Chassis_0' },
      { name: 'Chassis_1', locationNumber: 'U1' },
    ];
    expect(keys(withoutEmptyColumns(FIELDS, items, ['locationNumber']))).toEqual(
      ['name', 'locationNumber', 'identifyLed'],
    );
  });

  it('never drops columns that are not listed', () => {
    expect(keys(withoutEmptyColumns(FIELDS, [{}], ['locationNumber']))).toEqual(
      ['name', 'identifyLed'],
    );
  });

  it('keeps listed columns while the table is still loading', () => {
    expect(
      keys(withoutEmptyColumns(FIELDS, [], ['locationNumber'], { keep: true })),
    ).toEqual(['name', 'locationNumber', 'identifyLed']);
  });

  it('treats missing or sparse items as no values', () => {
     
    const sparse = [, { name: 'BMC_0' }];
    expect(keys(withoutEmptyColumns(FIELDS, sparse, ['locationNumber']))).toEqual(
      ['name', 'identifyLed'],
    );
    expect(keys(withoutEmptyColumns(FIELDS, null, ['locationNumber']))).toEqual(
      ['name', 'identifyLed'],
    );
  });
});
