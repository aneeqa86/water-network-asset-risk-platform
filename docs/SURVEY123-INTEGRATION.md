# Survey123 integration

The Work Orders widget's **Open inspection form** button deep-links to a Survey123 form pre-filled with the selected asset. The form is optional and comes from App 3. Until it exists, the button opens the in-app inspection form instead.

## URL syntax (verified)

From Esri's Survey123 docs, [Launch the web app](https://doc.esri.com/en/arcgis-survey123/latest/get-started/integrate-launchwebapp.html) and [Launch the field app](https://doc.esri.com/en/arcgis-survey123/latest/get-started/integrate-launchfieldapp.html) (read 2026-11-29):

| Use | Format |
|---|---|
| Web app | `https://survey123.arcgis.com/share/<itemID>?field:<question>=<value>&...` |
| Field app | `arcgis-survey123://?itemID=<itemID>&field:<question>=<value>` |
| Other portal | add `portalUrl=https://<portal>` |
| Open in | `open=web` (default), `native` (field app if installed) or `menu` (user chooses) |
| Hide parts of the web form | `hide=navbar,header,description,footer,...` |

Question names are the XLSForm `name` column (not the label) and are case sensitive. Values with spaces, `+` or other special characters must be percent-encoded. Questions inside repeats cannot be pre-filled.

`buildSurvey123Url()` (`shared-code/lib/water/survey123.ts`) builds exactly this and is unit-tested (`tests/survey123.test.ts`). It returns `null` when no valid 32-character form ID is configured, which is what switches the button to the in-app form.

## What the link pre-fills

| Question (default name) | Value |
|---|---|
| `asset_id` | e.g. `VALV-000123` |
| `asset_type` | `PIPE`, `VALVE` or `HYDRANT` |
| `asset_guid` | the asset's GlobalID (the form should also copy it into `pipe_guid`, `valve_guid` or `hydrant_guid` by asset type, with a calculation) |

The question names are widget settings (`surveyAssetIdQuestion`, `surveyAssetTypeQuestion`).

## Contract for App 3's form

So inspections from Survey123 land in the same table and show up in this app:

- Submit to the **Inspections** table of the editable layer (or a layer with the same fields, see [DATA-MODEL.md](DATA-MODEL.md)).
- Questions: `asset_id` (text, read-only), `asset_type` (select one: PIPE, VALVE, HYDRANT, read-only), `asset_guid` (hidden, `esriFieldTypeGUID`), `inspected_on` (date), `condition_score` (integer 1 to 5), `defects` (select multiple from the Defect domain), `notes`, `inspector` (default `${username}`), `source` (hidden, default `SURVEY`), `inspection_id` (calculated, for example `concat('INS-', format-date(now(), '%Y%m%d'), '-', substr(once(uuid()), 0, 5))`).
- Share the form with the two editor groups.

## Configure it

1. Put the form's item ID in `.env` as `SURVEY123_FORM_ITEM_ID=<id>` (or pass `--survey-form-id`).
2. `scripts\build_experience.py`, then `pnpm package:download` and redeploy.
3. Or set it in the builder: Work Orders widget > Settings > Survey123 > Survey form item ID.
