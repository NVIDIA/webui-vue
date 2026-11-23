const isEmptyValue = (value) =>
  value === undefined || value === null || value === '';

/**
 * Drop the listed columns when no item has a value for them, so a table
 * does not show a column of '--' for a property the service never reports.
 * Other fields, and the listed ones while any item has a value, are kept in
 * order. Pass keep while the table is still loading so a column that will
 * have a value does not pop in after the fetch.
 */
export function withoutEmptyColumns(fields, items, keys, { keep = false } = {}) {
  if (keep) return fields;
  return fields.filter(
    (field) =>
      !keys.includes(field?.key) ||
      (items ?? []).some((item) => !isEmptyValue(item?.[field.key])),
  );
}
