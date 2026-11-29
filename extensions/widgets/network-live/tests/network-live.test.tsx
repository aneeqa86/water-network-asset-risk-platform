import { React, Immutable, getAppStore } from 'jimu-core'
import { widgetRender, wrapWidget } from 'jimu-for-test'
import { fireEvent } from '@testing-library/react'
import _Widget from '../src/runtime/widget'
import defaultMessages from '../src/runtime/translations/default'
import { DEFAULT_TELEMETRY, DEFAULT_ZONES, LIVE_STATE_KEY, LIVE_STATE_WIDGET_ID } from 'widgets/shared-code/water'

const config = Immutable({ telemetry: DEFAULT_TELEMETRY, zones: DEFAULT_ZONES, alertLikelihoodBump: 1, rewriteRenderers: false })

describe('network live widget', () => {
  it('labels everything as simulated, shows each zone and can pause', () => {
    const render = widgetRender()
    const Widget = wrapWidget(_Widget, { config } as any)
    const { getAllByText, getByText, getAllByRole } = render(<Widget widgetId='nl1' />)
    expect(getAllByText(defaultMessages.nlSimulated).length).toBeGreaterThanOrEqual(2)
    expect(getByText(defaultMessages.nlSimulatedNote)).toBeTruthy()
    for (const z of DEFAULT_ZONES) expect(getAllByText(z.code).length).toBeGreaterThan(0)
    expect(getAllByRole('img').length).toBe(DEFAULT_ZONES.length + 1)
    const pause = getByText(defaultMessages.nlPause)
    fireEvent.click(pause)
    expect(getByText(defaultMessages.nlResume).getAttribute('aria-pressed')).toBe('true')
  })

  it('publishes zone bumps to app state for the risk matrix', () => {
    const render = widgetRender()
    const Widget = wrapWidget(_Widget, { config } as any)
    render(<Widget widgetId='nl2' />)
    const state = getAppStore().getState().widgetsState?.[LIVE_STATE_WIDGET_ID]?.[LIVE_STATE_KEY]
    expect(state?.simulated).toBe(true)
    expect(Object.keys(state?.statuses ?? {}).sort()).toEqual(DEFAULT_ZONES.map(z => z.code).sort())
  })
})
