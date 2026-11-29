// Tiny, safe SQL-92 builders for ArcGIS `where` clauses. Field names are validated, values are quoted.

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function assertField (name: string): string {
  if (!FIELD_RE.test(name)) throw new Error(`Invalid field name: ${name}`)
  return name
}

export function quote (value: string | number): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite number in SQL')
    return String(value)
  }
  return `'${value.replace(/'/g, "''")}'`
}

export function inList (field: string, values: ReadonlyArray<string | number>): string {
  if (values.length === 0) return '1=0'
  return `${assertField(field)} IN (${values.map(quote).join(', ')})`
}

export function and (...parts: string[]): string {
  const p = parts.filter(Boolean)
  if (p.length === 0) return '1=1'
  return p.length === 1 ? p[0] : p.map(x => `(${x})`).join(' AND ')
}

export function or (...parts: string[]): string {
  const p = parts.filter(Boolean)
  if (p.length === 0) return '1=0'
  return p.length === 1 ? p[0] : p.map(x => `(${x})`).join(' OR ')
}
