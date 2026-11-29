/*
 * Canonical data contract: the ONLY shape the accrual engine understands.
 * Every data source (mock JSON, S/4HANA OData, Databricks SQL) must deliver these datasets with these field names.
 * Types: s = string, n = number, b = boolean (true/false, 'X', 'true', '1'), d = date or timestamp string.
 * OData property names are the UpperCamelCase form of these names (CompanyCode, PoNumber, GlAccount ...); the adapter converts.
 * Databricks columns must use these exact snake_case names (alias them in config/databricks.sql.json).
 */
(function (root, factory) {
    if (typeof sap !== "undefined" && sap.ui && sap.ui.define) { sap.ui.define([], factory); }
    else { module.exports = factory(); }
}(this, function () {
    "use strict";
    var DATASETS = {
        periodStatus: { title: "Period status", key: ["company_code", "fiscal_year", "period"], single: true, fields: {
            company_code: "s", fiscal_year: "s", period: "s", status: "s", is_year_end: "b", is_special: "b", snapshot_id: "s", snapshot_ts: "d" },
            note: "status is OPEN or CLOSED. period is YYYY-MM. is_year_end is true for the last regular period of the fiscal year; is_special for special periods." },
        poItems: { title: "Purchase order items (open)", key: ["company_code", "po_number", "item"], fields: {
            company_code: "s", po_number: "s", item: "s", vendor_id: "s", material_group: "s", uom: "s", order_qty: "n", gr_qty: "n", invoiced_qty: "n",
            net_price: "n", price_unit: "n", doc_currency: "s", delivery_complete: "b", final_invoice: "b", deleted: "b", scheduled_qty_due: "n",
            gl_account: "s", cost_center: "s", order_id: "s", wbs_element: "s", profit_center: "s", expense_recognised_at_gr: "b", item_text: "s" },
            note: "One row per PO item with cumulative GR and invoiced quantities. scheduled_qty_due = quantity scheduled up to the period end. expense_recognised_at_gr = true when a goods receipt already posted the expense." },
        serviceEntrySheets: { title: "Service entry sheets", key: ["company_code", "ses_number", "item"], fields: {
            company_code: "s", ses_number: "s", po_number: "s", item: "s", vendor_id: "s", accepted_value: "n", invoiced_value: "n", doc_currency: "s",
            status: "s", posted_to_grir: "b", gl_account: "s", cost_center: "s", order_id: "s", wbs_element: "s", profit_center: "s", item_text: "s" },
            note: "status ACCEPTED when released. posted_to_grir = true when the acceptance already posted expense through GR/IR." },
        grirItems: { title: "GR/IR items (used only when GRIR_TREATMENT = RECLASS)", key: ["company_code", "po_number", "item"], fields: {
            company_code: "s", po_number: "s", item: "s", gr_value: "n", invoice_value: "n", doc_currency: "s" },
            note: "Goods receipt value minus invoice value per PO item." },
        contracts: { title: "Recurring contracts", key: ["company_code", "contract_id"], fields: {
            company_code: "s", contract_id: "s", vendor_id: "s", monthly_fee: "n", doc_currency: "s", start_date: "d", end_date: "d", last_invoiced_through: "d",
            active: "b", gl_account: "s", cost_center: "s", order_id: "s", wbs_element: "s", profit_center: "s", item_text: "s" },
            note: "last_invoiced_through is the end date of the last invoiced period (for example 2026-09-30)." },
        estimateScopes: { title: "Estimate scopes (finance-owned allow-list lives in estimateAllowlist)", key: ["company_code", "scope_id"], fields: {
            company_code: "s", scope_id: "s", description: "s", gl_account: "s", cost_center: "s", profit_center: "s", doc_currency: "s", seasonality_json: "s" },
            note: "seasonality_json is optional: a JSON object like {\"11\":1.1,\"12\":1.2} of factors by month number." },
        estimateHistory: { title: "Estimate history (monthly amounts per scope)", key: ["company_code", "scope_id", "period"], fields: {
            company_code: "s", scope_id: "s", period: "s", amount: "n" }, note: "Monthly actual expense per scope in the scope's document currency." },
        history: { title: "Prior accruals (agent and manual)", key: ["company_code", "ref_key", "period"], fields: {
            company_code: "s", ref_key: "s", period: "s", accrual_type: "s", amount_cc: "n", reversal_status: "s", gl_account: "s", cost_center: "s",
            vendor_id: "s", material_group: "s", source: "s" },
            note: "ref_key = TYPE:REF:BASIS as the engine builds it (for example PO:4500001002/10:DUE_NOT_RECEIVED). For accruals not created by the agent (manual postings) use BASIS = * (for example PO:4500001006/10:*), which matches any basis. reversal_status is NONE, PENDING or REVERSED. source is AGENT or MANUAL. Manual accruals must be included." },
        glSummary: { title: "Accrual account balances", key: ["company_code", "period", "gl_account"], fields: {
            company_code: "s", period: "s", gl_account: "s", balance_cc: "n", open_item_total_cc: "n" },
            note: "Used for the tie-out gate and for the account impact shown in the simulation." },
        fxRates: { title: "Exchange rates", key: ["from_ccy", "to_ccy", "rate_type", "valid_date"], fields: {
            from_ccy: "s", to_ccy: "s", rate_type: "s", valid_date: "d", rate: "n" }, note: "rate converts one unit of from_ccy into to_ccy. The engine uses the latest valid_date on or before the posting date." },
        policy: { title: "Accrual policy parameters (one row per company code)", key: ["company_code"], single: true, fields: {
            company_code: "s", company_currency: "s", global_currency: "s", ledgers: "s", accrual_doc_type: "s", line_threshold: "n", escalation_threshold: "n",
            tie_out_tolerance: "n", grir_treatment: "s", prorate_partial: "b", rate_type: "s", global_rate_type: "s", line_split: "n", freshness_hours: "n",
            year_end_same_as_month_end: "b", require_cost_center: "b", estimate_range: "n", estimate_lookback: "n" },
            note: "ledgers is a comma list such as 0L. grir_treatment is SKIP or RECLASS. Finance owns these values." },
        accountMapping: { title: "Account mapping by accrual type", key: ["company_code", "accrual_type"], fields: {
            company_code: "s", accrual_type: "s", expense_account: "s", liability_account: "s", doc_type: "s" },
            note: "accrual_type is PO, SES, GRIR, CONTRACT or ESTIMATE. For GRIR, expense_account is the GR/IR clearing account that is debited. A missing row makes the engine use a marked PLACEHOLDER account." },
        estimateAllowlist: { title: "Estimate allow-list", key: ["company_code", "scope_id"], fields: { company_code: "s", scope_id: "s" },
            note: "Only scopes listed here are estimated. Empty means no estimates." },
        costCenters: { title: "Cost center master", key: ["company_code", "cost_center"], fields: { company_code: "s", cost_center: "s", blocked: "b", profit_center: "s" },
            note: "Used to validate and to reject blocked cost centers." },
        glAccounts: { title: "G/L account master", key: ["company_code", "gl_account"], fields: { company_code: "s", gl_account: "s", blocked: "b", name: "s" },
            note: "Used to validate accounts." },
        // ---- optional datasets (v2): not needed for the accrual calculation; used for context, evidence and the admin connection test
        accrualEngineObjects: { optional: true, title: "Standard Accrual Engine objects (context)", key: ["company_code", "object_type", "reference", "period"], fields: {
            company_code: "s", object_type: "s", reference: "s", period: "s", planned_amount_cc: "n", posted_amount_cc: "n", status: "s", last_run_date: "d" },
            note: "Read-only view of what the standard SAP Accrual Engine already holds (purchase order, service entry sheet and manual accrual objects). object_type is PO, SES or MANUAL. Shown as context and used for evidence; the agent does not recalculate these." },
        serviceInfo: { optional: true, single: true, title: "Service information (admin connection test)", key: ["service_id"], fields: {
            service_id: "s", service_version: "s", s4_release: "s", system_id: "s", snapshot_id: "s", snapshot_ts: "d", capabilities: "s", read_only: "b" },
            note: "One row describing the service: version, S/4HANA release, system id, current snapshot and a comma list of capabilities (for example PO,SES,CONTRACT,ESTIMATE,ACE). read_only must be true." },
        policyDocument: { optional: true, title: "Policy document (finance handbook text)", key: ["company_code", "doc_id"], fields: {
            company_code: "s", doc_id: "s", title: "s", doc_version: "s", valid_from: "d", approved_by: "s", text: "s" },
            note: "Optional. The finance policy text that the numeric policy parameters come from, shown as evidence in the app. Not used in any calculation." }
    };
    // Optional lineage columns any dataset may carry. The app shows them in the evidence panel.
    var COMMON = { source_system: "s", extracted_at: "d" };

    function toBool(v) { return v === true || v === "true" || v === "X" || v === "x" || v === 1 || v === "1" || v === "Y"; }
    function coerce(dataset, row) {
        var def = DATASETS[dataset]; var out = {};
        Object.keys(def.fields).forEach(function (f) {
            var t = def.fields[f]; var v = row[f];
            if (v === undefined || v === null) { out[f] = t === "n" ? 0 : (t === "b" ? false : ""); return; }
            if (t === "n") { out[f] = typeof v === "number" ? v : parseFloat(String(v).replace(/,/g, "")) || 0; }
            else if (t === "b") { out[f] = toBool(v); }
            else { out[f] = String(v); }
        });
        Object.keys(COMMON).forEach(function (c) { if (row[c] !== undefined && row[c] !== null && row[c] !== "") { out[c] = String(row[c]); } });
        return out;
    }
    function toSnake(name) {
        return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").toLowerCase();
    }
    function toUpperCamel(name) { return name.split("_").map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1); }).join(""); }
    var CORE = Object.keys(DATASETS).filter(function (k) { return !DATASETS[k].optional; });
    var OPTIONAL = Object.keys(DATASETS).filter(function (k) { return DATASETS[k].optional; });
    return { DATASETS: DATASETS, CORE: CORE, OPTIONAL: OPTIONAL, COMMON: COMMON, coerce: coerce, toSnake: toSnake, toUpperCamel: toUpperCamel, toBool: toBool };
}));
