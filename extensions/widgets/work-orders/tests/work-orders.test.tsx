import { React } from 'jimu-core'
import { withThemeIntlRender } from 'jimu-for-test'
import { fireEvent, waitFor } from '@testing-library/react'
import { InspectionForm, WorkOrderForm } from '../src/runtime/forms'
import { AssetPanel } from '../src/runtime/asset-panel'
import defaultMessages from '../src/runtime/translations/default'
import { DemoDataService } from 'widgets/shared-code/water'

const translate = (id: string, v?: { [key: string]: string | number }) =>
  (defaultMessages[id] ?? id).replace(/\{(\w+)\}/g, (_m: string, k: string) => String(v?.[k] ?? ''))
const asset = { assetId: 'VALV-000001', assetType: 'VALVE' as const, assetGuid: '{G}' }

const config: any = {
  surveyFormItemId: '', surveyOpen: 'web', surveyAssetIdQuestion: 'asset_id', surveyAssetTypeQuestion: 'asset_type',
  allowedTypes: { asMutable: () => ['REPAIR', 'INSPECT'] }, allowedPriorities: { asMutable: () => ['P1', 'P3'] }, crews: { asMutable: () => ['Crew A'] }
}

describe('inspection form', () => {
  it('blocks invalid input and announces errors', async () => {
    const render = withThemeIntlRender()
    const onSubmit = jest.fn(() => Promise.resolve())
    const { getByText, getByLabelText, findByRole } = render(
      <InspectionForm asset={asset} defaultInspector='' translate={translate} idPrefix='t' onCancel={() => undefined} onSubmit={onSubmit} />
    )
    fireEvent.click(getByText(defaultMessages.woSave))
    expect((await findByRole('alert')).textContent).toBe(defaultMessages.woFormErrors)
    expect(getByLabelText(defaultMessages.woInspector).getAttribute('aria-invalid')).toBe('true')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits a valid inspection with source APP', async () => {
    const render = withThemeIntlRender()
    const onSubmit = jest.fn(() => Promise.resolve())
    const { getByText, getByLabelText } = render(
      <InspectionForm asset={asset} defaultInspector='Tester' translate={translate} idPrefix='t2' onCancel={() => undefined} onSubmit={onSubmit} />
    )
    fireEvent.change(getByLabelText(defaultMessages.woCondition), { target: { value: '4' } })
    fireEvent.click(getByLabelText(defaultMessages.LEAK))
    fireEvent.click(getByText(defaultMessages.woSave))
    await waitFor(() => { expect(onSubmit).toHaveBeenCalled() })
    const rec = (onSubmit.mock.calls[0] as any)[0]
    expect(rec).toMatchObject({ assetId: 'VALV-000001', assetType: 'VALVE', conditionScore: 4, defects: ['LEAK'], source: 'APP', inspector: 'Tester' })
    expect(rec.inspectionId).toMatch(/^INS-\d{8}-[A-Z2-9]{5}$/)
  })
})

describe('work order form', () => {
  it('offers only the allowed types and priorities from settings', () => {
    const render = withThemeIntlRender()
    const { getByLabelText } = render(
      <WorkOrderForm asset={asset} allowedTypes={['REPAIR', 'INSPECT']} allowedPriorities={['P1', 'P3']} crews={['Crew A']} inspections={[]}
        translate={translate} idPrefix='w' onCancel={() => undefined} onSubmit={() => Promise.resolve()} />
    )
    const types = Array.from((getByLabelText(defaultMessages.woType) as HTMLSelectElement).options).map(o => o.value)
    expect(types).toEqual(['REPAIR', 'INSPECT'])
    const prios = Array.from((getByLabelText(defaultMessages.woPriority) as HTMLSelectElement).options).map(o => o.value)
    expect(prios).toEqual(['P1', 'P3'])
  })
})

describe('asset panel in demo mode', () => {
  it('prompts for a selection, then saves to the session-only store', async () => {
    const render = withThemeIntlRender()
    const service = new DemoDataService(null, null)
    const onSaved = jest.fn()
    const { getByText, rerender, getByLabelText, findByText } = render(
      <AssetPanel asset={null} service={service} config={config} portalUrl='' username='' translate={translate} widgetId='p' onSaved={onSaved} />
    )
    expect(getByText(defaultMessages.woSelectAsset)).toBeTruthy()
    rerender(<AssetPanel asset={asset} service={service} config={config} portalUrl='' username='' translate={translate} widgetId='p' onSaved={onSaved} />)
    // No Survey123 form configured: the button opens the in-app form instead of a link.
    fireEvent.click(getByText(defaultMessages.woOpenForm))
    fireEvent.change(getByLabelText(defaultMessages.woCondition), { target: { value: '2' } })
    fireEvent.click(getByText(defaultMessages.woSave))
    await waitFor(() => { expect(onSaved).toHaveBeenCalledWith(expect.stringContaining('demo mode')) })
    expect(await findByText(/Inspections \(1\)/)).toBeTruthy()
    expect(service.pendingChanges).toBe(1)
  })

  it('renders a pre-filled Survey123 link when a form is configured', () => {
    const render = withThemeIntlRender()
    const form = 'ab12'.repeat(8)
    const { getByText } = render(
      <AssetPanel asset={asset} service={new DemoDataService(null, null)} config={{ ...config, surveyFormItemId: form }} portalUrl='' username='' translate={translate} widgetId='p2' onSaved={() => undefined} />
    )
    const link = getByText(defaultMessages.woOpenForm) as HTMLAnchorElement
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe(`https://survey123.arcgis.com/share/${form}?field:asset_id=VALV-000001&field:asset_type=VALVE&field:asset_guid=%7BG%7D`)
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })
})
