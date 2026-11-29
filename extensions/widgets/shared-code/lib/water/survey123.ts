// Survey123 deep links. Syntax verified against Esri's "Launch the web app" and "Launch the field app" docs:
//   web:   https://survey123.arcgis.com/share/<itemID>?field:<question>=<value>&portalUrl=...&open=web
//   field: arcgis-survey123://?itemID=<itemID>&field:<question>=<value>&portalUrl=...
// Question names are the XLSForm `name` column and are case sensitive. Values are percent-encoded.

export interface Survey123Options {
  /** Survey form item ID. Optional: without it there is no link and the in-app form is used. */
  formItemId?: string | null
  /** 'web' (browser), 'native' (field app if installed) or 'menu' (let the user choose). Default 'web'. */
  open?: 'web' | 'native' | 'menu'
  /** Portal hosting the survey, for example the experience's portal URL. Omit for ArcGIS Online's default. */
  portalUrl?: string | null
  /** Question names in the form for the asset ID and asset type. */
  assetIdQuestion?: string
  assetTypeQuestion?: string
  /** Extra questions to prefill, e.g. { asset_guid: '{...}' }. */
  extra?: { [key: string]: string | number | null | undefined }
  /** Use the field app URL scheme instead of the web link. */
  fieldApp?: boolean
  /** Web app only: comma-separated parts to hide, e.g. 'navbar,footer'. */
  hide?: string
}

const ITEM_ID_RE = /^[0-9a-f]{32}$/i
const QUESTION_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

export function isSurveyItemId (id: string | null | undefined): id is string {
  return !!id && ITEM_ID_RE.test(id.trim())
}

/** Returns the deep link, or null when no valid form is configured (the caller then uses the in-app form). */
export function buildSurvey123Url (assetId: string, assetType: string, o: Survey123Options): string | null {
  if (!isSurveyItemId(o.formItemId)) return null
  const id = o.formItemId.trim().toLowerCase()
  const params: Array<[string, string]> = []
  const add = (k: string, v: string | number | null | undefined) => {
    if (v === null || v === undefined || v === '') return
    params.push([k, String(v)])
  }
  if (o.fieldApp) add('itemID', id)
  if (o.portalUrl) add('portalUrl', o.portalUrl.replace(/\/+$/, ''))
  const fields: { [key: string]: string | number | null | undefined } = {
    [o.assetIdQuestion || 'asset_id']: assetId,
    [o.assetTypeQuestion || 'asset_type']: assetType,
    ...o.extra
  }
  for (const [q, v] of Object.entries(fields)) {
    if (!QUESTION_RE.test(q)) throw new Error(`Invalid Survey123 question name: ${q}`)
    add(`field:${q}`, v)
  }
  if (!o.fieldApp) {
    add('open', o.open && o.open !== 'web' ? o.open : null)
    add('hide', o.hide)
  }
  // encodeURIComponent keeps ':' in keys readable by encoding only the values; Survey123 expects literal 'field:'.
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
  return o.fieldApp
    ? `arcgis-survey123://?${query}`
    : `https://survey123.arcgis.com/share/${id}${query ? `?${query}` : ''}`
}
