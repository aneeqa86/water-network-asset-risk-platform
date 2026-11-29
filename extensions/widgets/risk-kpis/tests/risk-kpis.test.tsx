import { React, Immutable } from 'jimu-core'
import { widgetRender, wrapWidget } from 'jimu-for-test'
import _Widget from '../src/runtime/widget'

describe('risk kpis widget', () => {
  it('shows a placeholder until data sources are configured', () => {
    const render = widgetRender()
    const Widget = wrapWidget(_Widget, { config: Immutable({ layers: [], workOrdersDataSourceId: '', woStatusField: 'status', woDueField: 'due_on', inspectionIntervalYears: { PIPE: 5, VALVE: 2, HYDRANT: 1 }, colors: {} }) } as any)
    const { container } = render(<Widget widgetId='kp1' />)
    expect(container.querySelector('.jimu-widget-placeholder')).toBeTruthy()
  })
})
