/*
 * Posting logic: builds the SAP payload and SIMULATES posting. It never posts.
 * execute() exists so the full flow is visible, but it refuses unless config.execute.allowExecute is true AND the chosen adapter
 * supplies a poster. This POC build ships no poster, so execute always refuses.
 */
(function (root, factory) {
    if (typeof sap !== "undefined" && sap.ui && sap.ui.define) { sap.ui.define(["./AccrualEngine"], factory); }
    else { module.exports = factory(require("./AccrualEngine")); }
}(this, function (Engine) {
    "use strict";

    function neutralPayload(j) {
        return { ledger: j.ledger, header: j.header, items: j.items.map(function (i) { return { item_no: i.item_no, debit_credit: i.dc, gl_account: i.gl_account, amount: i.amount_cc, currency: i.currency,
            cost_center: i.cost_center, order_id: i.order_id, wbs_element: i.wbs_element, profit_center: i.profit_center, assignment: i.assignment, item_text: i.text }; }) };
    }
    // Indicative shape for BAPI_ACC_DOCUMENT_POST / BAPI_ACC_DOCUMENT_CHECK. Verify field names against the CX3 release before use.
    function bapiPayload(j, user) {
        var h = j.header; var d8 = function (s) { return s.replace(/-/g, ""); };
        return {
            DOCUMENTHEADER: { BUS_ACT: "RFBU", USERNAME: user || "", COMP_CODE: h.company_code, DOC_DATE: d8(h.document_date), PSTNG_DATE: d8(h.posting_date), DOC_TYPE: h.doc_type, REF_DOC_NO: h.reference, HEADER_TXT: h.header_text },
            ACCOUNTGL: j.items.map(function (i) { return { ITEMNO_ACC: pad10(i.item_no), GL_ACCOUNT: i.gl_account, ITEM_TEXT: i.text, COSTCENTER: i.cost_center, ORDERID: i.order_id, WBS_ELEMENT: i.wbs_element, PROFIT_CTR: i.profit_center, ALLOC_NMBR: i.assignment }; }),
            CURRENCYAMOUNT: j.items.map(function (i) { return { ITEMNO_ACC: pad10(i.item_no), CURR_TYPE: "00", CURRENCY: i.currency, AMT_DOCCUR: (i.dc === "S" ? 1 : -1) * i.amount_cc }; }),
            _reversal_conceptual: { reversal_date: h.reversal_date, reason: h.reversal_reason, note: "Reversal handling depends on the posting route; confirm in CX3" }
        };
    }
    function pad10(n) { return ("000000000" + n).slice(-10); }

    function reversalOf(j) {
        return { ledger: j.ledger, header: Object.assign({}, j.header, { posting_date: j.header.reversal_date, document_date: j.header.reversal_date, header_text: "Reversal of " + j.header.header_text, reference: j.header.reference + "-R" }),
            items: j.items.map(function (i) { return Object.assign({}, i, { dc: i.dc === "S" ? "H" : "S" }); }), scheduled_only: true };
    }

    function validate(j, ctx) {
        var msgs = [];
        var add = function (type, text) { msgs.push({ type: type, text: text }); };
        if (!j.totals.balanced) { add("E", "Journal does not balance: debit " + j.totals.debit + " credit " + j.totals.credit); }
        if (!j.items.length) { add("E", "Journal has no lines"); }
        // the stored totals are not trusted: debit and credit are added up again from the items
        var d2 = Engine.dec(j.header.currency || "USD"), dr = 0, cr = 0;
        j.items.forEach(function (i) { if (i.dc === "S") { dr += i.amount_cc; } else { cr += i.amount_cc; } });
        if (j.items.length && Math.round(Engine.round(dr, d2) * Math.pow(10, d2)) !== Math.round(Engine.round(cr, d2) * Math.pow(10, d2))) {
            add("E", "Journal does not balance when the items are added up again: debit " + Engine.round(dr, d2) + " credit " + Engine.round(cr, d2));
        }
        // posting and document date must lie in the journal's own period
        var per = j.header.period || "";
        if (per && (String(j.header.posting_date || "").substring(0, 7) !== per || String(j.header.document_date || "").substring(0, 7) !== per)) {
            add("E", "Posting date " + j.header.posting_date + " or document date " + j.header.document_date + " is outside the period " + per);
        }
        if (ctx.periodStatus && ctx.periodStatus.status !== "OPEN") { add("E", "Period " + j.header.period + " is not open"); }
        if (ctx.periodStatus && (ctx.periodStatus.is_year_end || ctx.periodStatus.is_special) && !ctx.policy.year_end_same_as_month_end) { add("E", "Year-end or special period is on hold"); }
        var cc = {}; (ctx.masters.costCenters || []).forEach(function (c) { cc[c.cost_center] = c; });
        var gl = {}; (ctx.masters.glAccounts || []).forEach(function (g) { gl[g.gl_account] = g; });
        j.items.forEach(function (i) {
            if (!(i.amount_cc > 0)) { add("E", "Item " + i.item_no + " has a zero or negative amount"); }
            if (i.gl_account === "PLACEHOLDER") { add("E", "Item " + i.item_no + " uses a PLACEHOLDER account (finance has not supplied the mapping): SAP would reject it, not postable"); }
            else if ((ctx.masters.glAccounts || []).length && !gl[i.gl_account]) { add("E", "Item " + i.item_no + ": account " + i.gl_account + " not found"); }
            else if (gl[i.gl_account] && gl[i.gl_account].blocked) { add("E", "Item " + i.item_no + ": account " + i.gl_account + " is blocked"); }
            if (i.cost_center && cc[i.cost_center] && cc[i.cost_center].blocked) { add("E", "Item " + i.item_no + ": cost center " + i.cost_center + " is blocked"); }
        });
        if (j.items.length > 999) { add("E", "Journal has " + j.items.length + " line items: SAP allows 999 per document. Lower the line split (policy line_split)."); }
        if (j.items.length > (ctx.policy.line_split || 900) + 50) { add("W", "Item count is above the configured split; check the SAP line item limit"); }
        return msgs;
    }

    function simulate(journals, ctx) {
        var out = { ok: true, messages: [], documents: [], impact: [], simulated_at: new Date().toISOString() };
        if (!ctx.approval) { out.ok = false; out.messages.push({ type: "E", text: "No approval on record" }); return Promise.resolve(out); }
        if (!journals || !journals.length) { out.ok = false; out.messages.push({ type: "E", text: "There is no journal to simulate" }); return Promise.resolve(out); }
        // segregation of duties: the person who approves is not the person who prepared the run
        if (!ctx.approval.preparer || ctx.approval.user === ctx.approval.preparer) {
            out.ok = false; out.messages.push({ type: "E", text: "Segregation of duties: the approver must be a different person from the preparer (preparer: " + (ctx.approval.preparer || "not recorded") + ")" });
            return Promise.resolve(out);
        }
        return Engine.hashJournals(journals).then(function (h) {
            if (h !== ctx.approval.hash) { out.ok = false; out.messages.push({ type: "E", text: "The journal changed after approval. Approve again." }); return out; }
            var impact = {};
            journals.forEach(function (j, n) {
                var msgs = validate(j, ctx); out.messages = out.messages.concat(msgs.map(function (m) { return Object.assign({ journal: j.id }, m); }));
                var docNo = "SIM-" + ctx.runKey.substring(0, 8).toUpperCase() + "-" + (n + 1);
                var errors = msgs.filter(function (m) { return m.type === "E"; }).length;
                out.documents.push({ sim_doc: docNo, journal_id: j.id, ledger: j.ledger, status: errors ? "REJECTED_BY_CHECKS" : "SIMULATED", payload: neutralPayload(j), bapi_payload: bapiPayload(j, ctx.approval.user), reversal: reversalOf(j), totals: j.totals });
                if (errors) { out.ok = false; }
                j.items.forEach(function (i) { var k = i.gl_account; impact[k] = impact[k] || { gl_account: k, debit: 0, credit: 0 }; if (i.dc === "S") { impact[k].debit += i.amount_cc; } else { impact[k].credit += i.amount_cc; } });
            });
            var bal = {}; (ctx.glSummary || []).forEach(function (g) { bal[g.gl_account] = g.balance_cc; });
            out.impact = Object.keys(impact).sort().map(function (k) { var x = impact[k]; var net = Engine.round(x.debit - x.credit, 2); return { gl_account: k, debit: Engine.round(x.debit, 2), credit: Engine.round(x.credit, 2), net: net, balance_before: bal[k] === undefined ? null : bal[k], balance_after: bal[k] === undefined ? null : Engine.round(bal[k] + net * -1, 2) }; });
            out.messages.unshift({ type: out.ok ? "S" : "E", text: out.ok ? "Simulation passed. Nothing was sent to SAP." : "Simulation found errors. Nothing was sent to SAP." });
            return out;
        });
    }

    function execute() { throw new Error("Posting is disabled in this POC. Execute is not wired to any SAP credential."); }

    return { simulate: simulate, execute: execute, neutralPayload: neutralPayload, bapiPayload: bapiPayload, reversalOf: reversalOf, validate: validate };
}));
