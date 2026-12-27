// Accept one column exported from a spreadsheet. Never strip arbitrary columns or formulas.
export function volunteerColumn(text: string) {
  const rows = text
    .split(/\r\n?|\n/)
    .map((row) => row.trim().replace(/^"([^"]*)"$/, '$1'))
    .filter(Boolean)
  if (rows[0]?.toLowerCase() === 'email') rows.shift()
  if (
    !rows.length ||
    rows.length > 50 ||
    rows.some((row) => !/^[-a-z0-9._%+]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(row) || row.length > 254)
  )
    throw new Error('Expected one email column with 1–50 addresses.')
  return [...new Set(rows.map((row) => row.toLowerCase()))].join('\n')
}
