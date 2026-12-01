"""Builds the sanitised Experience Builder app config template (experience/template/config.json).

The template has three pages (Public, Inspector, Supervisor), a header with page navigation, sign-in and an
About window, and uses native widgets (Map with layer list and feature search, Legend, Table, Text, Menu,
Button, Login, Language switcher) plus the four custom widgets.

It contains NO org-specific values, only {{PLACEHOLDERS}} that scripts/build_experience.py fills from
content-manifest.json:
  {{PORTAL_URL}} {{PUBLIC_WEBMAP_ITEM_ID}} {{EDIT_SERVICE_ITEM_ID}} {{INSPECTORS_GROUP_ID}} {{SUPERVISORS_GROUP_ID}}
  {{SURVEY123_FORM_ITEM_ID}} {{CLIENT_ID}}

Regenerate with:  python experience/template_builder.py
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
TEMPLATE_DIR = HERE / "template"
EXB_VERSION = json.loads((ROOT / "config" / "exb.json").read_text(encoding="utf-8"))["exbVersion"]
RISK = json.loads((ROOT / "config" / "risk-model.json").read_text(encoding="utf-8"))

PLACEHOLDERS = ["PORTAL_URL", "PUBLIC_WEBMAP_ITEM_ID", "EDIT_SERVICE_ITEM_ID", "INSPECTORS_GROUP_ID", "SUPERVISORS_GROUP_ID", "SURVEY123_FORM_ITEM_ID", "CLIENT_ID"]
P = {k: "{{" + k + "}}" for k in PLACEHOLDERS}

WEBMAP_DS = "dataSource_1"
LAYER_IDS = {"pipes": "wn-pipes", "valves": "wn-valves", "hydrants": "wn-hydrants", "inspections": "wn-inspections", "workorders": "wn-workorders"}


def child(name: str) -> str:
    """Experience Builder names a web map's child data source `${webMapDsId}-${layerId}`."""
    return f"{WEBMAP_DS}-{LAYER_IDS[name]}"


def use_ds(name: str, fields: list[str] | None = None) -> dict:
    u = {"dataSourceId": child(name), "mainDataSourceId": child(name), "rootDataSourceId": WEBMAP_DS}
    if fields:
        u["fields"] = fields
    return u


# ---------------------------------------------------------------- widgets

def w(wid: str, uri: str, label: str, config: dict, **extra) -> dict:
    out = {"id": wid, "uri": uri, "label": label, "version": EXB_VERSION, "config": config, "visible": True}
    out.update(extra)
    return out


ABOUT_HTML = (
    "<h2>About this app</h2>"
    "<p><strong>Synthetic data for demonstration.</strong> The water network, asset ages, breaks, inspections and work orders are generated "
    "by a seeded script along real OpenStreetMap roads in Al Malqa, Riyadh. It is not a real utility network.</p>"
    "<p><strong>Simulated telemetry.</strong> Pressure values in Network Live are generated in your browser. No sensors or live feeds are connected.</p>"
    "<p><strong>Demo mode.</strong> Visitors can try the Inspector and Supervisor pages. Changes stay in your browser tab and are not saved. "
    "Signed-in members of the inspector or supervisor groups edit the real layers.</p>"
    "<p><strong>Risk model.</strong> Likelihood x consequence, each 1 to 5, inspired by ISO 55000 style asset management. Weights and expected lives are illustrative.</p>"
    "<p><strong>Data sources.</strong> Roads, hospitals, schools and the district boundary: © OpenStreetMap contributors, ODbL 1.0. Basemap: Esri.</p>"
    "<p>Built with ArcGIS Experience Builder Developer Edition and the ArcGIS Maps SDK for JavaScript by Aneeqa Abrar, GIS Architect. "
    "Source code and documentation are on GitHub (aneeqa86/water-network-asset-risk-platform).</p>"
)


def widgets() -> dict:
    colors = RISK["bands"]["colors"]
    thresholds = RISK["bands"]["thresholds"]
    matrix_layers = [
        {"dataSourceId": child("pipes"), "label": "Pipes", "assetType": "PIPE", "likelihoodField": "likelihood_score", "consequenceField": "consequence_score", "zoneField": "pressure_zone"},
        {"dataSourceId": child("valves"), "label": "Valves", "assetType": "VALVE", "likelihoodField": "likelihood_score", "consequenceField": "consequence_score", "zoneField": "pressure_zone"},
        {"dataSourceId": child("hydrants"), "label": "Hydrants", "assetType": "HYDRANT", "likelihoodField": "likelihood_score", "consequenceField": "consequence_score", "zoneField": "pressure_zone"},
    ]
    matrix_cfg = {"layers": matrix_layers, "thresholds": thresholds, "colors": colors, "labels": {}, "applyTelemetry": True, "defaultView": "ALL", "display": "matrix"}
    risk_fields = ["likelihood_score", "consequence_score", "pressure_zone"]
    matrix_uds = [use_ds("pipes", risk_fields), use_ds("valves", risk_fields), use_ds("hydrants", risk_fields)]

    wo_base = json.loads((ROOT / "extensions" / "widgets" / "work-orders" / "config.json").read_text(encoding="utf-8"))
    wo_base.update({
        "assetLayers": [
            {"dataSourceId": child("pipes"), "assetType": "PIPE", "assetIdField": "asset_id", "globalIdField": "GlobalID"},
            {"dataSourceId": child("valves"), "assetType": "VALVE", "assetIdField": "asset_id", "globalIdField": "GlobalID"},
            {"dataSourceId": child("hydrants"), "assetType": "HYDRANT", "assetIdField": "asset_id", "globalIdField": "GlobalID"},
        ],
        "inspectionsDataSourceId": child("inspections"),
        "workOrdersDataSourceId": child("workorders"),
        "editItemId": P["EDIT_SERVICE_ITEM_ID"],
        "editorGroupIds": [P["INSPECTORS_GROUP_ID"], P["SUPERVISORS_GROUP_ID"]],
        "surveyFormItemId": P["SURVEY123_FORM_ITEM_ID"],
    })
    wo_uds = [use_ds("pipes", ["asset_id", "GlobalID"]), use_ds("valves", ["asset_id", "GlobalID"]), use_ds("hydrants", ["asset_id", "GlobalID"]),
              use_ds("inspections"), use_ds("workorders")]
    live_cfg = json.loads((ROOT / "extensions" / "widgets" / "network-live" / "config.json").read_text(encoding="utf-8"))
    live_cfg["alertLikelihoodBump"] = RISK["telemetry"]["alertLikelihoodBump"]

    def map_widget(wid: str, label: str) -> dict:
        return w(wid, "widgets/arcgis/arcgis-map/", label, {
            "toolConfig": {"canZoom": True, "canHome": True, "canSearch": True, "canLayers": True, "canScaleBar": True, "canNavigation": False, "canCompass": False},
            "isUseCustomMapState": False, "initialMapDataSourceID": WEBMAP_DS, "showPopupUponSelection": True,
        }, useDataSources=[{"dataSourceId": WEBMAP_DS, "mainDataSourceId": WEBMAP_DS}])

    out = {
        # header
        "w_title": w("w_title", "widgets/common/text/", "Title", {
            "text": "<p><strong>Water Network Asset Risk Platform</strong> <span style=\"opacity:.8\">· Al Malqa, Riyadh · Synthetic data for demonstration</span></p>",
            "style": {"wrap": False}}),
        # Explicit link colours: the default theme draws menu links black (active: brand blue) on the blue header,
        # about 2:1 contrast. White text with a translucent highlight passes WCAG AA.
        "w_menu": w("w_menu", "widgets/common/menu/", "Pages", {
            "type": "nav", "vertical": False, "menuStyle": "default", "advanced": True,
            "variant": {"item": {
                "default": {"color": "#FFFFFF", "bg": "transparent"},
                "hover": {"color": "#FFFFFF", "bg": "rgba(255,255,255,0.14)"},
                "active": {"color": "#FFFFFF", "bg": "rgba(255,255,255,0.22)", "bold": True},
            }}}),
        "w_about_btn": w("w_about_btn", "widgets/common/button/", "About", {
            "functionConfig": {"text": "About", "toolTip": "About this app, data sources and the synthetic data notice",
                               "linkParam": {"linkType": "DIALOG", "value": "dialog_about"}},
            "styleConfig": {"themeStyle": {"quickStyleType": "default"}}}),  # tertiary is black text on the blue header
        "w_lang": w("w_lang", "widgets/common/language-switcher/", "Language", {"type": "dropdown", "useIcon": True}),
        "w_login": w("w_login", "widgets/common/login/", "Sign in", {}),
        "w_about_text": w("w_about_text", "widgets/common/text/", "About text", {"text": ABOUT_HTML, "style": {"wrap": True}}),
        # public
        "w_map_public": map_widget("w_map_public", "Map (public)"),
        "w_matrix_public": w("w_matrix_public", "widgets/risk-matrix/", "Risk Matrix", copy.deepcopy(matrix_cfg), useDataSources=copy.deepcopy(matrix_uds)),
        "w_legend_public": w("w_legend_public", "widgets/arcgis/legend/", "Legend", {}, useMapWidgetIds=["w_map_public"]),
        "w_table_public": w("w_table_public", "widgets/common/table/", "Asset table", {
            **json.loads((ROOT / "experience" / "native-defaults" / "table.json").read_text(encoding="utf-8")),
            "tableMode": "MAP", "enableSelect": True, "selectMode": "SINGLE", "enableDelete": False, "enableRelatedRecords": True,
        }, useMapWidgetIds=["w_map_public"]),
        # inspector
        "w_map_inspector": map_widget("w_map_inspector", "Map (inspector)"),
        "w_workorders_inspector": w("w_workorders_inspector", "widgets/work-orders/", "Inspections and work orders", {**copy.deepcopy(wo_base), "mode": "asset"},
                                    useDataSources=copy.deepcopy(wo_uds)),
        # supervisor
        "w_map_supervisor": map_widget("w_map_supervisor", "Map (supervisor)"),
        "w_zones_supervisor": w("w_zones_supervisor", "widgets/risk-matrix/", "Risk by pressure zone", {**copy.deepcopy(matrix_cfg), "display": "zones", "defaultView": "PIPE"},
                                useDataSources=copy.deepcopy(matrix_uds)),
        "w_board_supervisor": w("w_board_supervisor", "widgets/work-orders/", "Work order board", {**copy.deepcopy(wo_base), "mode": "board"},
                                useDataSources=copy.deepcopy(wo_uds)),
        "w_live_supervisor": w("w_live_supervisor", "widgets/network-live/", "Network Live (simulated)", live_cfg, useMapWidgetIds=["w_map_supervisor"]),
        "w_kpis_supervisor": w("w_kpis_supervisor", "widgets/risk-kpis/", "Network KPIs", {
            "layers": [
                {"dataSourceId": child("pipes"), "assetType": "PIPE", "bandField": "risk_band", "statusField": "status", "lastInspectedField": "last_inspected_on", "lengthField": "length_m"},
                {"dataSourceId": child("valves"), "assetType": "VALVE", "bandField": "risk_band", "statusField": "status", "lastInspectedField": "last_inspected_on"},
                {"dataSourceId": child("hydrants"), "assetType": "HYDRANT", "bandField": "risk_band", "statusField": "status", "lastInspectedField": "last_inspected_on"},
            ],
            "workOrdersDataSourceId": child("workorders"), "woStatusField": "status", "woDueField": "due_on",
            "inspectionIntervalYears": RISK["inspectionIntervalYears"], "colors": colors,
        }, useDataSources=[use_ds("pipes", ["risk_band", "status", "last_inspected_on", "length_m"]), use_ds("valves", ["risk_band", "status", "last_inspected_on"]),
                           use_ds("hydrants", ["risk_band", "status", "last_inspected_on"]), use_ds("workorders", ["status", "due_on"])]),
    }
    return out


# ---------------------------------------------------------------- layouts

def item(wid: str, left: str, top: str, width: str, height: str) -> dict:
    return {
        "type": "WIDGET", "widgetId": wid,
        "bbox": {"left": left, "top": top, "width": width, "height": height},
        "setting": {"autoProps": {"width": "CUSTOM", "height": "CUSTOM"}},
    }


def fixed(lid: str, items: list[dict]) -> dict:
    content = {str(i + 1): it for i, it in enumerate(items)}
    return {"id": lid, "type": "FIXED", "order": list(content.keys()), "content": content}


def layouts() -> dict:
    L = {}
    # header: title | pages | about | language | sign in
    L["layout_header"] = fixed("layout_header", [
        item("w_title", "1%", "0%", "38%", "100%"),
        item("w_menu", "40%", "10%", "30%", "80%"),
        item("w_about_btn", "71%", "15%", "7%", "70%"),
        item("w_lang", "79%", "15%", "9%", "70%"),
        item("w_login", "89%", "10%", "10%", "80%"),  # 7% truncated "Sign in" to "S." at 1440 px
    ])
    L["layout_header_sm"] = fixed("layout_header_sm", [
        item("w_menu", "1%", "5%", "62%", "90%"),
        item("w_about_btn", "64%", "15%", "16%", "70%"),
        item("w_login", "81%", "10%", "18%", "80%"),
    ])
    L["layout_about"] = fixed("layout_about", [item("w_about_text", "4%", "3%", "92%", "94%")])
    # public
    L["layout_public"] = fixed("layout_public", [
        item("w_map_public", "0%", "0%", "68%", "64%"),
        item("w_table_public", "0%", "64%", "68%", "36%"),
        item("w_matrix_public", "68%", "0%", "32%", "64%"),
        item("w_legend_public", "68%", "64%", "32%", "36%"),
    ])
    L["layout_public_sm"] = fixed("layout_public_sm", [
        item("w_map_public", "0%", "0%", "100%", "45%"),
        item("w_matrix_public", "0%", "45%", "100%", "55%"),
    ])
    # inspector
    L["layout_inspector"] = fixed("layout_inspector", [
        item("w_map_inspector", "0%", "0%", "62%", "100%"),
        item("w_workorders_inspector", "62%", "0%", "38%", "100%"),
    ])
    L["layout_inspector_sm"] = fixed("layout_inspector_sm", [
        item("w_map_inspector", "0%", "0%", "100%", "42%"),
        item("w_workorders_inspector", "0%", "42%", "100%", "58%"),
    ])
    # supervisor
    L["layout_supervisor"] = fixed("layout_supervisor", [
        item("w_kpis_supervisor", "0%", "0%", "100%", "16%"),
        item("w_map_supervisor", "0%", "16%", "40%", "46%"),
        item("w_zones_supervisor", "0%", "62%", "40%", "38%"),
        item("w_board_supervisor", "40%", "16%", "60%", "50%"),
        item("w_live_supervisor", "40%", "66%", "60%", "34%"),
    ])
    L["layout_supervisor_sm"] = fixed("layout_supervisor_sm", [
        item("w_kpis_supervisor", "0%", "0%", "100%", "24%"),
        item("w_board_supervisor", "0%", "24%", "100%", "44%"),
        item("w_live_supervisor", "0%", "68%", "100%", "32%"),
    ])
    return L


def page(pid: str, label: str, layout: str, default: bool) -> dict:
    return {
        "id": pid, "label": label, "type": "NORMAL", "mode": "FIT_WINDOW", "icon": "",
        "layout": {"LARGE": layout, "MEDIUM": layout, "SMALL": f"{layout}_sm"},
        "header": True, "footer": False, "isVisible": True, "isDefault": default, "autoOpenDialogId": "",
    }


def build() -> dict:
    return {
        "name": "config",
        "template": "blankfullscreen",
        "exbVersion": EXB_VERSION,
        "originExbVersion": EXB_VERSION,
        "mainSizeMode": "LARGE",
        "theme": "themes/default/",
        "mainLocale": "en",
        "translations": [{"value": "en", "label": "English"}, {"value": "ar", "label": "العربية"}],
        "pages": {
            "page_public": page("page_public", "Public", "layout_public", True),
            "page_inspector": page("page_inspector", "Inspector", "layout_inspector", False),
            "page_supervisor": page("page_supervisor", "Supervisor", "layout_supervisor", False),
        },
        "pageStructure": [{"page_public": []}, {"page_inspector": []}, {"page_supervisor": []}],
        "header": {"layout": {"LARGE": "layout_header", "MEDIUM": "layout_header", "SMALL": "layout_header_sm"},
                   "height": {"LARGE": "56px", "MEDIUM": "56px", "SMALL": "52px"}},
        "footer": {"layout": {}, "height": {}},
        "dialogs": {
            "dialog_about": {
                "id": "dialog_about", "label": "About", "icon": "", "mode": "FIXED", "index": 0, "isSplash": False,
                "sizeMode": {"LARGE": {"position": "MIDDLE_CENTER", "width": "560px", "height": "520px", "offsetX": 0, "offsetY": 0, "widthMode": "CUSTOM", "heightMode": "CUSTOM"},
                             "SMALL": {"position": "MIDDLE_CENTER", "width": "92%", "height": "80%", "offsetX": 0, "offsetY": 0, "widthMode": "CUSTOM", "heightMode": "CUSTOM"}},
                "layout": {"LARGE": "layout_about", "MEDIUM": "layout_about", "SMALL": "layout_about"},
                "interactionType": None, "interactionStyles": None, "confirmBeforeClose": False, "alwaysShowConfirmation": False,
                "preventDisplayAgain": False, "closeWhenClickOverlay": True, "blockPage": True, "overlayColor": "rgba(0,0,0,0.45)",
                "dialogBackground": {"color": "var(--sys-color-surface-paper)", "fillType": "fill", "image": {"url": ""}},
            }
        },
        "layouts": layouts(),
        "widgets": widgets(),
        "sections": {}, "views": {}, "screenGroups": {}, "screens": {}, "controllerPanels": {}, "messageConfigs": {}, "widgetsManifest": {},
        "dataSources": {
            WEBMAP_DS: {"id": WEBMAP_DS, "type": "WEB_MAP", "sourceLabel": "Water Network Risk (public)", "itemId": P["PUBLIC_WEBMAP_ITEM_ID"], "portalUrl": P["PORTAL_URL"]},
        },
        "attributes": {
            "title": "Water Network Asset Risk Platform",
            "description": "Asset risk, inspections and work orders for a synthetic water network in Al Malqa, Riyadh. Synthetic data for demonstration.",
            "portalUrl": P["PORTAL_URL"], "clientId": P["CLIENT_ID"], "tags": ["water", "asset management", "risk", "synthetic"],
        },
        "forBuilderAttributes": {"lockLayout": False, "viewPortSize": {"MEDIUM": {"width": 768, "height": 1024}, "SMALL": {"width": 375, "height": 812}}},
    }


def info() -> dict:
    return {
        "id": "", "title": "Water Network Asset Risk Platform", "type": "Web Experience", "owner": "", "created": 0, "modified": 0,
        "snippet": "Asset risk, inspections and work orders for a synthetic water network. Synthetic data for demonstration.",
        "description": "", "tags": ["water", "asset management", "risk", "synthetic"], "thumbnail": None,
        "typeKeywords": ["Web Experience", "status: Published"],
    }


def main() -> None:
    TEMPLATE_DIR.mkdir(parents=True, exist_ok=True)
    (TEMPLATE_DIR / "config.json").write_text(json.dumps(build(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (TEMPLATE_DIR / "info.json").write_text(json.dumps(info(), indent=2) + "\n", encoding="utf-8")
    print(f"wrote {TEMPLATE_DIR / 'config.json'}")


if __name__ == "__main__":
    main()
