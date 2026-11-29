# Web AppBuilder to Experience Builder: a practical migration guide

**Scope and honesty note.** This is a guide, not a case study. This project did not migrate a real Web AppBuilder (WAB) app: new WAB apps can no longer be created in ArcGIS Online, and I have no legacy app to migrate. The guide draws on Esri's published guidance and on building the Experience Builder (ExB) app in this repository, whose widgets cover several common WAB patterns.

**About the dates.** Esri has moved the WAB dates more than once, and its own pages have not always agreed. The dates below were checked on 2026-11-29 against the Esri pages listed in [Sources](#sources). Esri's blog and support sites refused automated reading, so the wording was confirmed from their search-indexed text rather than a full read. Open the links to confirm before you quote a date to a client.

## 1. Why and when

| Platform | Status (as published by Esri) |
|---|---|
| ArcGIS Online | Retirement extended and phased: no new WAB apps from **Q1 2026**, no updates to existing apps from **Q4 2026**, full retirement in **Q2 2027**, when existing WAB apps stop working. Esri's life-cycle page has at times shown Q1 2027 instead; plan for the earlier date. |
| ArcGIS Enterprise | **11.5** (released May 2025) contains the last version of WAB. **12.0** removes WAB and Configurable Apps: WAB apps can no longer be viewed, created or edited after upgrading, although their items remain in the portal. 12.0 is a short-term support release. |
| WAB Developer Edition | Retired **1 July 2024**, together with the ArcGIS API for JavaScript 3.x it is built on. |

Why move even before the deadline: WAB runs on the 3.x JavaScript API, which receives no further fixes, so browser changes can break apps with no remedy. ExB is built on the current ArcGIS Maps SDK for JavaScript (5.1 in ExB 1.21) and its web components.

As of this guide's date (late November 2026), ArcGIS Online is in the "no updates to existing apps" phase.

## 2. Widget mapping

| Web AppBuilder widget | Experience Builder equivalent | Notes |
|---|---|---|
| Map | **Map** | One or more web maps or scenes per widget; maps can be synced. |
| Header / Splash | **Header** section + **Text**, **Image**; **Window** (dialog) with splash setting | This project's About window is a dialog opened by a **Button**. |
| Layer List | **Map Layers** (or the Map widget's built-in layer list tool) | |
| Legend | **Legend** | |
| Attribute Table | **Table** | Map mode reads layers from a map widget, as on this project's Public page. |
| Search | **Search**, or the Map widget's search tool | Feature search only (`disablePlaceFinder`) avoids geocoding. |
| Query | **Query** | |
| Filter / Group Filter | **Filter** | |
| Select | **Select** | |
| Edit / Smart Editor | **Edit** | Smart Editor's attribute actions map partly to Arcade form calculations. |
| Chart / Infographic | **Chart**; Arcade in **Text** | |
| Draw / Measurement | **Draw**, **Measurement** | |
| Print | **Print** | |
| Bookmark | **Bookmark** | |
| Basemap Gallery | **Basemap Gallery** | |
| Coordinate / Scalebar | **Coordinates**, Map scale bar tool | |
| Near Me / Incident Analysis | **Near Me** | |
| Directions | **Directions** | Uses routing credits. |
| Screening / Situation Awareness | **Near Me**, **Analysis** | Often a custom widget is simpler. |
| Summary / Info Summary | **Chart**, **List** with statistics, or a custom widget | See this repo's Risk KPIs widget. |
| Custom WAB widget (Dojo, 3.x) | **Custom ExB widget** (React, jimu, Maps SDK) | Must be rewritten. |

Custom-widget patterns shown in this repository:

| Common WAB custom widget idea | ExB pattern here |
|---|---|
| A summary grid that filters the map | Risk Matrix: statistics query through the data source, then `updateQueryParams()` so map and table filter together |
| A form that writes related records | Work Orders: data-source reads, REST `applyEdits` with the session token, validation in shared code |
| A timer-driven status panel | Network Live: a pure generator, React state, app state for cross-widget messages |
| Configurable panels | Every widget has a settings panel with data source selectors and validation |

## 3. What cannot be migrated automatically

- **Custom WAB widgets** (Dojo, `jimu.js` 2.x, 3.x API): rewrite them as ExB widgets.
- **Themes**: WAB themes do not carry over; rebuild the look with ExB themes and page templates.
- **Layout**: WAB's panels and placeholders do not map one-to-one onto ExB's fixed, grid or flow layouts. Redesign each page for large, medium and small screens.
- **Widget-to-widget publish/subscribe code**: replace it with ExB message actions, data actions, shared data sources or app state.
- **Configuration made in a widget's JSON** in WAB Developer Edition: re-enter it in ExB settings.
- **URL parameters**: ExB supports its own set; update links that external systems use.
- **Web map dependency**: ExB uses the same web maps, so check pop-ups and Arcade in Map Viewer first (Map Viewer Classic is also being retired).

Esri's Express mode in ExB (available in ArcGIS Online and in Enterprise 11.5) simplifies rebuilding straightforward apps.

## 4. Step-by-step plan

1. **Inventory.** List every WAB app, its owner, users, web maps and widgets. In Enterprise, Esri provides a script that finds deprecated app items. Mark apps that are unused and can be retired instead of migrated.
2. **Classify.** For each app: out-of-the-box widgets only (rebuild with Express or full mode), configuration-heavy (rebuild and test carefully), or custom widgets (needs development).
3. **Fix the maps first.** Open each web map in the current Map Viewer, update pop-ups, labels and Arcade, and remove layers that are no longer needed.
4. **Prototype one app** per category. Agree the page layout and the widget equivalents with users.
5. **Rewrite custom widgets** in the ExB Developer Edition that matches your target: the current release for ArcGIS Online deployments via download, or the version matching your Enterprise release (for example 1.17 for 11.5, 1.18 for 12.0, 1.20 for 12.1).
6. **Build, then run both apps side by side** for a short period with the same users.
7. **Redirect.** Update links, bookmarks and embedded iframes, and add a notice to the old app pointing to the new one.
8. **Retire** the old app before the platform deadline, and keep a record of what replaced it.

## 5. Testing checklist

- [ ] Every web map layer, pop-up and Arcade expression renders as before (or better).
- [ ] Every WAB widget function has an ExB equivalent or a documented replacement.
- [ ] Sharing: the ExB item and its maps have the same audience as the WAB app; no edit layer became public.
- [ ] Sign-in works for named users; anonymous access works where it should.
- [ ] Editing: create, update and delete work with the right roles and fail cleanly without them.
- [ ] URL parameters and deep links that other systems use still work.
- [ ] Layouts work at large, medium and small sizes and on a phone.
- [ ] Keyboard navigation, focus order, labels and contrast (WCAG 2.1 AA) are checked.
- [ ] Language and right-to-left layouts, if used.
- [ ] Performance: first load and common interactions are no slower.
- [ ] Custom widgets: unit tests pass, the type-check passes, the build passes for the target ExB version.
- [ ] Users have signed off; the old app shows a redirect notice.

## Sources

- Esri, "ArcGIS Web AppBuilder in ArcGIS Online Retirement Extended": https://www.esri.com/arcgis-blog/products/web-appbuilder/announcements/arcgis-web-appbuilder-in-arcgis-online-retirement-extended
- Esri, "ArcGIS Web AppBuilder Roadmap for Retirement": https://www.esri.com/arcgis-blog/products/web-appbuilder/announcements/arcgis-web-appbuilder-roadmap-for-retirement
- Esri Support, ArcGIS Web AppBuilder life cycle: https://support.esri.com/en-us/products/arcgis-web-appbuilder/life-cycle
- Esri Support, Deprecation: ArcGIS Web AppBuilder: https://support.esri.com/en-us/knowledge-base/deprecation-arcgis-web-appbuilder-000036340
- Esri, "ArcGIS Enterprise 12: Are your web apps ready?": https://www.esri.com/arcgis-blog/products/arcgis-enterprise/administration/arcgis-enterprise-12-are-your-web-apps-ready
- Esri Support, script to identify deprecated web app items in ArcGIS Enterprise: https://support.esri.com/en-us/knowledge-base/script-to-identify-deprecated-web-app-items-in-arcgis-e-000038795
- Esri, "Resources for Migrating from ArcGIS Web AppBuilder to Experience Builder": https://www.esri.com/arcgis-blog/products/experience-builder/announcements/resources-for-migrating-from-arcgis-web-appbuilder-to-experience-builder
- Esri Community, Migration resources for ArcGIS Web AppBuilder: https://community.esri.com/t5/arcgis-experience-builder-documents/migration-resources-for-arcgis-web-appbuilder/ta-p/1272580
- Esri Developers, Experience Builder release versions (version mapping): https://developers.arcgis.com/experience-builder/guide/release-versions/
- Esri Developers, Widget and theme deployment: https://developers.arcgis.com/experience-builder/guide/widget-theme-deployment/
