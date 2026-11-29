import { React, Immutable } from 'jimu-core'
import { widgetRender, wrapWidget, withThemeIntlRender } from 'jimu-for-test'
import { fireEvent } from '@testing-library/react'
import _Widget from '../src/runtime/widget'
import { MatrixGrid, textOn } from '../src/runtime/matrix-grid'
import { bucket } from 'widgets/shared-code/water'
import defaultMessages from '../src/runtime/translations/default'

const T = { Moderate: 5, High: 10, Critical: 16 }
const COLORS = { Low: '#2e7d32', Moderate: '#f9a825', High: '#ef6c00', Critical: '#c62828' }
const translate = (id: string, v?: { [key: string]: string | number }) =>
  (defaultMessages[id] ?? id).replace(/\{(\w+)\}/g, (_m: string, k: string) => String(v?.[k] ?? ''))

describe('risk matrix widget', () => {
  it('shows a placeholder until data sources and fields are configured', () => {
    const render = widgetRender()
    const Widget = wrapWidget(_Widget, { config: Immutable({ layers: [], thresholds: T, colors: COLORS, labels: {}, applyTelemetry: true, defaultView: 'ALL' }) } as any)
    const { container, queryAllByRole } = render(<Widget widgetId='rm1' />)
    // ExB's placeholder shows its message in the builder only; at runtime it is an icon tile.
    expect(container.querySelector('.jimu-widget-placeholder')).toBeTruthy()
    expect(queryAllByRole('grid')).toHaveLength(0)
  })
})

describe('matrix grid', () => {
  const result = bucket([
    { likelihood: 4, consequence: 4, count: 3 },
    { likelihood: 1, consequence: 1, count: 10 }
  ], T)

  it('renders 25 labelled, keyboard-reachable cells with counts and band totals', () => {
    const render = withThemeIntlRender()
    const onToggle = jest.fn()
    const { getAllByRole, getByLabelText } = render(
      <MatrixGrid result={result} thresholds={T} colors={COLORS} bandLabel={b => b} selected={['L4C4']} onToggle={onToggle} translate={translate} />
    )
    const cells = getAllByRole('button')
    expect(cells).toHaveLength(25)
    expect(cells.filter(c => c.getAttribute('tabindex') === '0')).toHaveLength(1)
    const critical = getByLabelText(/^Likelihood 4, consequence 4, Critical risk, 3 assets, filtering$/)
    expect(critical.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(getByLabelText(/^Likelihood 1, consequence 1, Low risk, 10 assets$/))
    expect(onToggle).toHaveBeenCalledWith({ l: 1, c: 1 })
  })

  it('moves focus with arrow keys', () => {
    const render = withThemeIntlRender()
    const { getByLabelText } = render(
      <MatrixGrid result={result} thresholds={T} colors={COLORS} bandLabel={b => b} selected={[]} onToggle={() => undefined} translate={translate} />
    )
    const start = getByLabelText(/^Likelihood 5, consequence 1,/)
    start.focus()
    fireEvent.keyDown(start, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Likelihood 5, consequence 2,/)
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^Likelihood 4, consequence 2,/)
  })

  it('picks a readable text colour for each band', () => {
    expect(textOn('#c62828')).toBe('#ffffff')
    expect(textOn('#f9a825')).toBe('#111111')
  })
})
