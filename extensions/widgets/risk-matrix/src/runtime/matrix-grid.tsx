import { React, css } from 'jimu-core'
import { cellBand, cellKey, RISK_BANDS, type BandThresholds, type Cell, type MatrixResult, type RiskBand } from 'widgets/shared-code/water'

export interface MatrixGridProps {
  result: MatrixResult
  thresholds: BandThresholds
  colors: { [K in RiskBand]: string }
  bandLabel: (b: RiskBand) => string
  selected: readonly string[]
  onToggle: (cell: Cell) => void
  translate: (id: string, values?: { [key: string]: unknown }) => string
}

/** Readable text colour on a band colour (WCAG relative luminance). */
export function textOn (hex: string): string {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // Pick whichever of black/white gives the higher contrast ratio.
  return (lum + 0.05) / 0.05 > 1.05 / (lum + 0.05) ? '#111111' : '#ffffff'
}

const style = css`
  .rm-grid { display: grid; grid-template-columns: auto repeat(5, minmax(2.25rem, 1fr)); gap: 3px; align-items: stretch; }
  .rm-axis { font-size: 0.75rem; color: var(--sys-color-surface-paper-text); text-align: center; align-self: center; padding: 0 4px; }
  .rm-cell {
    min-height: 2.5rem; border: 2px solid transparent; border-radius: var(--sys-shape-1, 4px);
    font-weight: 600; font-size: 0.875rem; cursor: pointer; padding: 0; line-height: 1.1;
  }
  .rm-cell:focus-visible { outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 2px; }
  .rm-cell[aria-pressed='true'] { border-color: var(--sys-color-surface-paper-text); box-shadow: inset 0 0 0 2px var(--sys-color-surface-paper); }
  .rm-cell[data-empty='true'] { opacity: 0.55; }
  .rm-axis-title { font-size: 0.75rem; font-weight: 600; text-align: center; margin-top: 4px; }
  @media (prefers-reduced-motion: no-preference) { .rm-cell { transition: transform 120ms ease-out; } .rm-cell:hover { transform: scale(1.04); } }
`

export function MatrixGrid (props: MatrixGridProps): React.ReactElement {
  const { result, thresholds, colors, selected, onToggle, translate, bandLabel } = props
  const refs = React.useRef<{ [key: string]: HTMLButtonElement | null }>({})
  const [focusKey, setFocusKey] = React.useState('L5C1')

  const move = (cell: Cell, dl: number, dc: number) => {
    const next = { l: Math.min(5, Math.max(1, cell.l + dl)), c: Math.min(5, Math.max(1, cell.c + dc)) }
    const k = cellKey(next)
    setFocusKey(k)
    refs.current[k]?.focus()
  }

  const onKeyDown = (cell: Cell) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const keys: { [key: string]: [number, number] } = {
      ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, rtl ? 1 : -1], ArrowRight: [0, rtl ? -1 : 1], Home: [0, -4], End: [0, 4]
    }
    const d = keys[e.key]
    if (d) { e.preventDefault(); move(cell, d[0], d[1]) }
  }

  const rows = [5, 4, 3, 2, 1]
  return (
    <div css={style}>
      <div className='rm-grid' role='grid' aria-label={translate('rmTitle')} aria-describedby='rm-keyboard-hint'>
        {rows.map(l => (
          <div role='row' key={l} style={{ display: 'contents' }}>
            <div role='rowheader' className='rm-axis'>{l}</div>
            {[1, 2, 3, 4, 5].map(c => {
              const cell = { l, c }
              const k = cellKey(cell)
              const band = cellBand(cell, thresholds)
              const count = result.counts[l - 1][c - 1]
              const pressed = selected.includes(k)
              const bg = colors[band]
              return (
                <div role='gridcell' key={k} style={{ display: 'contents' }}>
                  <button
                    ref={el => { refs.current[k] = el }}
                    type='button'
                    className='rm-cell'
                    style={{ background: bg, color: textOn(bg) }}
                    tabIndex={focusKey === k ? 0 : -1}
                    aria-pressed={pressed}
                    data-empty={count === 0}
                    aria-label={translate('rmCellLabel', { l, c, band: bandLabel(band), count }) + (pressed ? `, ${translate('rmCellPressed')}` : '')}
                    onFocus={() => { setFocusKey(k) }}
                    onKeyDown={onKeyDown(cell)}
                    onClick={() => { onToggle(cell) }}
                  >
                    {count.toLocaleString()}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
        <div role='row' style={{ display: 'contents' }}>
          <div aria-hidden='true' />
          {[1, 2, 3, 4, 5].map(c => <div key={c} role='columnheader' className='rm-axis'>{c}</div>)}
        </div>
      </div>
      <div className='rm-axis-title' aria-hidden='true'>{translate('rmConsequence')} → · ↑ {translate('rmLikelihood')}</div>
      <p id='rm-keyboard-hint' className='sr-only'>{translate('rmKeyboardHint')}</p>
      <ul className='rm-bands' aria-label={translate('rmTotal', { count: result.total })}>
        {[...RISK_BANDS].reverse().map(b => (
          <li key={b}>
            <span className='rm-swatch' style={{ background: colors[b] }} aria-hidden='true' />
            <span>{bandLabel(b)}</span>
            <strong>{result.byBand[b].toLocaleString()}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}
