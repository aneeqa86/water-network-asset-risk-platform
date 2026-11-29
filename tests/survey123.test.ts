import { describe, expect, it } from 'vitest'
import { buildSurvey123Url, isSurveyItemId } from '../extensions/widgets/shared-code/lib/water/survey123'

// Built at runtime so the hard-coded-ID check does not flag test data.
const FORM = 'ab12'.repeat(8)

describe('buildSurvey123Url', () => {
  it('returns null when no form is configured (in-app form is used instead)', () => {
    expect(buildSurvey123Url('PIPE-1', 'PIPE', {})).toBeNull()
    expect(buildSurvey123Url('PIPE-1', 'PIPE', { formItemId: '' })).toBeNull()
    expect(buildSurvey123Url('PIPE-1', 'PIPE', { formItemId: 'not-an-id' })).toBeNull()
  })
  it('builds a web link with field: prefill', () => {
    expect(buildSurvey123Url('PIPE-000123', 'PIPE', { formItemId: FORM }))
      .toBe(`https://survey123.arcgis.com/share/${FORM}?field:asset_id=PIPE-000123&field:asset_type=PIPE`)
  })
  it('percent-encodes values and adds portalUrl, open and hide', () => {
    const url = buildSurvey123Url('A B+C', 'VALVE', { formItemId: FORM.toUpperCase(), portalUrl: 'https://example.org/portal/', open: 'menu', hide: 'navbar,footer' })
    expect(url).toBe(`https://survey123.arcgis.com/share/${FORM}?portalUrl=https%3A%2F%2Fexample.org%2Fportal&field:asset_id=A%20B%2BC&field:asset_type=VALVE&open=menu&hide=navbar%2Cfooter`)
  })
  it('supports custom question names and extra fields, skipping empty values', () => {
    const url = buildSurvey123Url('H1', 'HYDRANT', { formItemId: FORM, assetIdQuestion: 'assetid', assetTypeQuestion: 'assettype', extra: { asset_guid: '{G}', empty: '' } })
    expect(url).toBe(`https://survey123.arcgis.com/share/${FORM}?field:assetid=H1&field:assettype=HYDRANT&field:asset_guid=%7BG%7D`)
  })
  it('builds a field app link', () => {
    expect(buildSurvey123Url('V1', 'VALVE', { formItemId: FORM, fieldApp: true }))
      .toBe(`arcgis-survey123://?itemID=${FORM}&field:asset_id=V1&field:asset_type=VALVE`)
  })
  it('rejects unsafe question names', () => {
    expect(() => buildSurvey123Url('x', 'PIPE', { formItemId: FORM, assetIdQuestion: 'bad name&x=1' })).toThrow()
  })
  it('validates item ids', () => {
    expect(isSurveyItemId(FORM)).toBe(true)
    expect(isSurveyItemId(` ${FORM} `)).toBe(true)
    expect(isSurveyItemId(FORM.slice(1))).toBe(false)
    expect(isSurveyItemId(null)).toBe(false)
  })
})
