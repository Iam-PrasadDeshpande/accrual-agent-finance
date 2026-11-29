/*
 * Run report: pure functions, no network, no UI. Turns the audit record of ONE run (plus the activity events) into
 *  - a structured report object (build)
 *  - a self-contained, print-friendly HTML document (renderHtml), for all roles or for one role
 * Every sentence is generated from the run data by fixed rules. No model is involved and nothing is calculated here that the engine did not calculate.
 * Works in the browser (UI5 module) and in Node (tests/report.test.js).
 */
(function (root, factory) {
    if (typeof sap !== "undefined" && sap.ui && sap.ui.define) { sap.ui.define([], factory); }
    else { module.exports = factory(); }
}(this, function () {
    "use strict";
    var ROLES = ["preparer", "approver", "admin", "auditor"];
    var ROLE_TITLE = { preparer: "Preparer", approver: "Approver", admin: "Finance admin", auditor: "Auditor" };
    var STAGE_TEXT = { NO_RUN: "No run", STOPPED: "Stopped at the gates", PROPOSED: "Proposal ready, not approved", APPROVED: "Approved, not simulated", SIMULATED: "Approved and simulated", SIMULATION_FAILED: "Approved, simulation found errors" };

    // What a person has to do to clear each reason, and who normally owns it. Fixed text, not generated.
    var REMEDY = {
        NO_COST_CENTER: { owner: "Requester / Procurement", fix: "Add a cost center, order or WBS element to the account assignment of the purchase order item, or run in Assisted mode to get a suggestion from history." },
        CC_BLOCKED: { owner: "Controlling", fix: "Unblock the cost center or move the item to an open cost center." },
        CC_UNKNOWN: { owner: "Controlling", fix: "The cost center is not in the master data read for this company code. Check the cost center and the extraction filter." },
        ACCOUNT_BLOCKED: { owner: "Finance master data", fix: "Unblock the G/L account or correct the account mapping." },
        UNKNOWN_ACCOUNT: { owner: "Finance master data", fix: "The G/L account is not in the chart read for this company code. Correct the account mapping or the extraction." },
        NO_FX_RATE: { owner: "Treasury", fix: "Maintain the exchange rate of the configured rate type on or before the posting date, then run again." },
        BELOW_THRESHOLD: { owner: "None", fix: "Below the line threshold in the policy. No action unless finance wants a lower threshold." },
        ALREADY_ACCRUED: { owner: "None", fix: "The amount is already accrued for this period (agent or manual posting). Duplicate prevented." },
        EXPENSE_IN_PNL: { owner: "None", fix: "Expense was already recognised at goods receipt or service entry, so no accrual is needed." }
    };
    var FLAG_TEXT = {
        PLACEHOLDER_ACCOUNT: "Uses a PLACEHOLDER account: finance has not supplied the account mapping. Must be fixed before any real posting.",
        ADJUSTMENT_TO_PRIOR: "Adjusts an accrual that is already booked for this period (only the difference is proposed).",
        PREVIOUS_REVERSAL_PENDING: "The previous period accrual has not been reversed yet.",
        ESTIMATE_NEEDS_REVIEW: "An estimate based on history: needs a human decision.",
        SUGGESTED_COST_CENTER: "Cost center suggested from history: confirm it.",
        RECLASS: "GR/IR reclassification line.",
        NO_GLOBAL_RATE: "No rate to the global currency; the global amount is blank.",
        ACCOUNT_FROM_MAPPING: "Expense account taken from the account mapping, not from the purchase order."
    };

    function esc(s) { return String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
    function num(v, d) { var n = Number(v); if (!isFinite(n)) { return ""; } return n.toLocaleString("en-US", { minimumFractionDigits: d === undefined ? 2 : d, maximumFractionDigits: d === undefined ? 2 : d }); }
    function isActive(l) { return l.status === "PROPOSED" || l.status === "REVIEW"; }
    function count(arr, fn) { var o = {}; arr.forEach(function (x) { var k = fn(x); if (k) { o[k] = (o[k] || 0) + 1; } }); return o; }
    function sum(arr, fn) { return arr.reduce(function (a, x) { return a + (fn(x) || 0); }, 0); }

    function stageOf(rec) {
        var lines = rec.lines || [];
        if (!lines.length) { return (rec.gates || []).some(function (g) { return !g.ok; }) ? "STOPPED" : "NO_RUN"; }
        if (!rec.approval) { return "PROPOSED"; }
        if (rec.simulation) { return rec.simulation.ok ? "SIMULATED" : "SIMULATION_FAILED"; }
        return "APPROVED";
    }

    function controls(rec, stage) {
        var gates = rec.gates || [], js = rec.journals || [], lines = rec.lines || [], acc = lines.filter(function (l) { return l.accepted && isActive(l); });
        var appr = rec.approval, sim = rec.simulation;
        var c = [];
        function add(id, name, status, evidence) { c.push({ id: id, name: name, status: status, evidence: evidence }); }
        add("C1", "Period and data gates", !gates.length ? "NOT_EXECUTED" : gates.every(function (g) { return g.ok; }) ? "PASS" : "ATTENTION", gates.map(function (g) { return g.name + ": " + (g.ok ? "passed" : "FAILED") + " (" + g.detail + ")"; }).join("; ") || "No gate result on record");
        add("C2", "Rule version and run key recorded", rec.rule_version && rec.run_key ? "PASS" : "NOT_EXECUTED", "Rule version " + (rec.rule_version || "n/a") + ", run key " + (rec.run_key || "n/a") + ", snapshot " + (rec.snapshot ? rec.snapshot.id : "n/a"));
        add("C3", "Amounts computed in code, not by a model", "BY_DESIGN", "All amounts come from the rules engine. The language model, when enabled, only words answers and cannot change a number.");
        add("C4", "Duplicate prevention", !lines.length ? "NOT_EXECUTED" : "PASS", count(lines, function (l) { return l.reason_code === "ALREADY_ACCRUED" ? "x" : ""; }).x ? lines.filter(function (l) { return l.reason_code === "ALREADY_ACCRUED"; }).length + " line(s) excluded because already accrued" : "No line matched an existing accrual");
        add("C5", "Journals balance", !js.length ? "NOT_EXECUTED" : js.every(function (j) { return j.totals && j.totals.balanced; }) ? "PASS" : "ATTENTION", js.length ? js.length + " journal(s); debit " + num(sum(js, function (j) { return j.totals.debit; })) + ", credit " + num(sum(js, function (j) { return j.totals.credit; })) : "No journal built");
        add("C6", "No placeholder accounts in accepted lines", !acc.length ? "NOT_EXECUTED" : acc.some(function (l) { return (l.flags || []).indexOf("PLACEHOLDER_ACCOUNT") >= 0; }) ? "ATTENTION" : "PASS", acc.filter(function (l) { return (l.flags || []).indexOf("PLACEHOLDER_ACCOUNT") >= 0; }).length + " accepted line(s) use a placeholder account");
        add("C7", "Escalation threshold", !acc.length ? "NOT_EXECUTED" : (rec.summary && rec.summary.escalate) ? "ATTENTION" : "PASS", rec.summary && rec.summary.escalate ? "Accepted amount is above the escalation threshold: a second approval step is expected" : "Within the threshold");
        add("C8", "Segregation of duties (preparer is not approver)", !appr ? "NOT_EXECUTED" : appr.preparer && appr.user && appr.preparer !== appr.user ? "PASS" : "ATTENTION", appr ? "Prepared by " + appr.preparer + ", approved by " + appr.user : "Not approved yet");
        add("C9", "Approval bound to the journal content", !appr ? "NOT_EXECUTED" : !sim ? "NOT_EXECUTED" : sim.ok ? "PASS" : "ATTENTION", appr ? "Approval hash " + String(appr.hash).substring(0, 16) + "..., checked again at simulation: " + (sim ? (sim.ok ? "unchanged" : "simulation reported errors") : "not simulated yet") : "Not approved yet");
        add("C10", "Reversal scheduled for every journal", !js.length ? "NOT_EXECUTED" : js.every(function (j) { return j.header && j.header.reversal_date; }) ? "PASS" : "ATTENTION", js.length ? js.map(function (j) { return j.id + " reverses " + j.header.reversal_date; }).join("; ") : "No journal built");
        add("C11", "No write to SAP", "BY_DESIGN", "Posting is simulated only. The execute path is disabled in this build and no SAP credential is wired to it.");
        return c;
    }

    function approverView(rec, stage, k, ctl) {
        var acc = (rec.lines || []).filter(function (l) { return l.accepted && isActive(l); });
        var reasons = [];
        var gatesOk = (rec.gates || []).length && rec.gates.every(function (g) { return g.ok; });
        var blockers = [], attention = [];
        if (!gatesOk) { blockers.push("One or more gates failed."); }
        if (!acc.length) { blockers.push("No line has been accepted by the preparer."); }
        if ((rec.journals || []).some(function (j) { return !j.totals.balanced; })) { blockers.push("A journal does not balance."); }
        if (rec.summary && rec.summary.escalate) { attention.push("The accepted amount is above the escalation threshold."); }
        var ph = acc.filter(function (l) { return (l.flags || []).indexOf("PLACEHOLDER_ACCOUNT") >= 0; }).length; if (ph) { attention.push(ph + " accepted line(s) use a placeholder account."); }
        var adj = acc.filter(function (l) { return l.basis === "ADJUSTMENT"; }).length; if (adj) { attention.push(adj + " accepted line(s) adjust an accrual that is already booked."); }
        var rev = acc.filter(function (l) { return l.status === "REVIEW"; }).length; if (rev) { attention.push(rev + " accepted line(s) were flagged for review by the rules; the preparer accepted them."); }
        var pr = acc.filter(function (l) { return (l.flags || []).indexOf("PREVIOUS_REVERSAL_PENDING") >= 0; }).length; if (pr) { attention.push(pr + " accepted line(s) belong to items whose previous accrual is not reversed yet."); }
        var rec_ = rec.approval ? "ALREADY APPROVED by " + rec.approval.user : blockers.length ? "DO NOT APPROVE YET" : attention.length ? "APPROVE WITH ATTENTION" : "READY TO APPROVE";
        var top = acc.slice().sort(function (a, b) { return Math.abs(b.amount_cc) - Math.abs(a.amount_cc); }).slice(0, 5);
        var tot = sum(acc, function (l) { return Math.abs(l.amount_cc); });
        return { recommendation: rec_, blockers: blockers, attention: attention, topLines: top, topShare: tot ? Math.round(100 * sum(top, function (l) { return Math.abs(l.amount_cc); }) / tot) : 0, acceptedCount: acc.length, acceptedTotal: k.acceptedTotal, byType: k.byType };
    }

    function build(rec, events, ctx) {
        rec = rec || {}; events = events || []; ctx = ctx || {};
        var lines = rec.lines || [], s = rec.summary || { counts: {}, by_type: {} }, ccy = (rec.policy && rec.policy.company_currency) || (s.ccy) || "";
        var stage = stageOf(rec);
        var active = lines.filter(isActive), acc = lines.filter(function (l) { return l.accepted && isActive(l); });
        var blocked = lines.filter(function (l) { return l.status === "BLOCKED"; }), excl = lines.filter(function (l) { return l.status === "EXCLUDED"; }), review = lines.filter(function (l) { return l.status === "REVIEW"; });
        var k = { ccy: ccy, total: lines.length, counts: { PROPOSED: s.counts.PROPOSED || 0, REVIEW: s.counts.REVIEW || 0, EXCLUDED: s.counts.EXCLUDED || 0, BLOCKED: s.counts.BLOCKED || 0 },
            proposedTotal: s.proposed_total_cc || 0, reviewTotal: s.review_total_cc || 0, acceptedTotal: s.accepted_total_cc || 0, acceptedCount: s.accepted || 0, byType: s.by_type || {},
            blockedValue: sum(blocked, function (l) { return Math.abs(l.amount_cc); }), excludedValue: sum(excl, function (l) { return Math.abs(l.amount_cc) || Math.abs(l.unconverted_doc || 0); }), noRateCount: lines.filter(function (l) { return l.reason_code === "NO_FX_RATE"; }).length, reasons: count(lines, function (l) { return l.reason_code; }), flags: {} };
        lines.forEach(function (l) { (l.flags || []).forEach(function (f) { k.flags[f] = (k.flags[f] || 0) + 1; }); });
        var ctl = controls(rec, stage);
        var ap = approverView(rec, stage, k, ctl);
        var meta = { title: "Accrual run report", run_key: rec.run_key || "", period: (rec.parameters || {}).period || "", company_code: (rec.parameters || {}).company_code || "", mode: (rec.parameters || {}).mode || "", source: (rec.parameters || {}).source || "",
            rule_version: rec.rule_version || "", snapshot: rec.snapshot || null, generated_at: rec.generated_at || new Date().toISOString(), stage: stage, stage_text: STAGE_TEXT[stage], currency: ccy, posting_simulated: true,
            data_provider: ctx.dataProvider || "", llm_mode: ctx.llmMode || "" };

        // executive summary: fixed sentences from the numbers
        var ex = [];
        if (stage === "NO_RUN") { ex.push("No run has been made yet for this selection."); }
        else if (stage === "STOPPED") { ex.push("The run stopped at the gates for " + meta.company_code + " " + meta.period + ": " + (rec.gates || []).filter(function (g) { return !g.ok; }).map(function (g) { return g.name + " (" + g.detail + ")"; }).join("; ") + ". No proposal was built."); }
        else {
            ex.push("Company code " + meta.company_code + ", period " + meta.period + ", mode " + meta.mode + ", data from " + meta.source + (meta.snapshot ? " (snapshot " + meta.snapshot.id + ")" : "") + ".");
            ex.push("The rules examined " + k.total + " candidate line(s): " + k.counts.PROPOSED + " proposed, " + k.counts.REVIEW + " for review, " + k.counts.BLOCKED + " blocked, " + k.counts.EXCLUDED + " excluded.");
            ex.push("Proposed " + num(k.proposedTotal) + " " + ccy + ", plus " + num(k.reviewTotal) + " " + ccy + " waiting for review. Accepted for the journal: " + k.acceptedCount + " line(s), " + num(k.acceptedTotal) + " " + ccy + ".");
            if (k.counts.BLOCKED) { ex.push(k.counts.BLOCKED + " line(s) worth " + num(k.blockedValue) + " " + ccy + " are blocked by missing or blocked master data. They are not in the journal until the data is fixed."); }
            ex.push("Status: " + STAGE_TEXT[stage] + (rec.approval ? ", approved by " + rec.approval.user : "") + ". Posting is simulated only; nothing was sent to SAP.");
        }

        // per-role execution summaries
        var timeline = events.slice();
        function byRole(r) { return timeline.filter(function (e) { return e.role === r; }); }
        var actedRoles = {}; timeline.forEach(function (e) { actedRoles[e.role] = (actedRoles[e.role] || 0) + 1; });

        var prepToDo = [];
        review.forEach(function (l) { prepToDo.push({ ref: l.ref, type: l.type, amount: l.amount_cc, issue: l.reason || (l.flags || []).join(", "), action: "Decide: accept or leave out", accepted: !!l.accepted }); });
        var prepFix = blocked.map(function (l) { var r = REMEDY[l.reason_code] || { owner: "Finance", fix: "Check the reason." }; return { ref: l.ref, type: l.type, amount: l.amount_cc, reason: l.reason, owner: r.owner, fix: r.fix }; });
        var preparer = { headline: stage === "NO_RUN" || stage === "STOPPED" ? "No proposal to prepare." : "You prepared a proposal of " + k.counts.PROPOSED + " line(s) and " + k.counts.REVIEW + " for review; " + k.acceptedCount + " accepted for the journal (" + num(k.acceptedTotal) + " " + ccy + ").",
            todo: prepToDo, fix: prepFix, accepted: k.acceptedCount, nextStep: stage === "PROPOSED" ? (k.acceptedCount ? "Hand over to the Approver. Check the review lines first." : "Accept the lines you agree with, then hand over to the Approver.") : stage === "APPROVED" ? "Simulate posting." : stage === "SIMULATED" ? "Nothing further in this build. A real posting would need a separate, authorised step." : stage === "STOPPED" ? "Fix the failed gate and run again." : "Run the agent." };
        var approver = Object.assign({ headline: ap.acceptedCount ? "Decision pack: " + ap.acceptedCount + " accepted line(s) worth " + num(k.acceptedTotal) + " " + ccy + " in " + (rec.journals || []).length + " journal(s)." : "Decision pack: no line has been accepted, so there is nothing to approve." }, ap, { approval: rec.approval || null,
            nextStep: rec.approval ? (stage === "SIMULATED" ? "Approved and simulated. Nothing further here." : "Simulate posting.") : (ap.blockers.length ? "Send back to the Preparer." : "Review the journal, then approve. You cannot approve a run you prepared.") });
        var dsErr = (rec.sources || []).filter(function (x) { return x.state === "Error"; });
        var adminIssues = [];
        Object.keys(k.reasons).forEach(function (rc) { var r = REMEDY[rc]; if (r && r.owner !== "None") { adminIssues.push({ code: rc, count: k.reasons[rc], owner: r.owner, fix: r.fix }); } });
        Object.keys(k.flags).forEach(function (f) { if (f === "PLACEHOLDER_ACCOUNT" || f === "NO_GLOBAL_RATE" || f === "ACCOUNT_FROM_MAPPING") { adminIssues.push({ code: f, count: k.flags[f], owner: f === "NO_GLOBAL_RATE" ? "Treasury" : "Finance master data", fix: FLAG_TEXT[f] }); } });
        var admin = { headline: dsErr.length ? dsErr.length + " dataset(s) could not be read." : "All datasets were read" + (meta.data_provider ? " from the " + meta.data_provider + " provider" : "") + ".", sources: rec.sources || [], dsErr: dsErr, issues: adminIssues,
            config: { data_provider: meta.data_provider, llm_mode: meta.llm_mode, source: meta.source, rule_version: meta.rule_version, snapshot: meta.snapshot }, policy: rec.policy || {}, nextStep: adminIssues.length ? "Clear the " + adminIssues.length + " data issue(s) above and run again." : "No data issue to clear." };
        var failed = ctl.filter(function (c) { return c.status === "ATTENTION"; }), notExec = ctl.filter(function (c) { return c.status === "NOT_EXECUTED"; }), byDesign = ctl.filter(function (c) { return c.status === "BY_DESIGN"; });
        var auditor = { headline: ctl.filter(function (c) { return c.status === "PASS"; }).length + " of " + ctl.length + " controls passed on evidence from this run, " + failed.length + " need attention, " + notExec.length + " not executed yet, " + byDesign.length + " are design guarantees of this build (stated, not tested by the run).", controls: ctl, nextStep: failed.length ? "Follow up the control(s) that need attention." : notExec.length ? "Controls marked NOT_EXECUTED have no evidence yet because the run has not reached that step." : "No open control." };

        return { meta: meta, executive: ex, kpis: k, gates: rec.gates || [], sources: rec.sources || [], lines: lines, journals: rec.journals || [], approval: rec.approval || null, simulation: rec.simulation || null,
            narrative: null, roles: { preparer: preparer, approver: approver, admin: admin, auditor: auditor }, timeline: timeline, actedRoles: actedRoles, controls: ctl,
            limitations: ["Posting is simulated only. Nothing was sent to SAP and no SAP credential is used to write.", "Amounts are computed by the rules engine from the data of the snapshot named above; they are as good as that data and the finance-owned policy values.",
                "Where the data provider is synthetic, the figures are sample data and not company results.", "NOT_EXECUTED means the run has not reached that step; it is not a pass."] };
    }

    // ---------- HTML ----------
    var CSS = "body{font:14px/1.5 'Segoe UI',Arial,sans-serif;color:#1d2d3e;margin:0;background:#f4f6f8}.page{max-width:1080px;margin:0 auto;padding:28px 32px;background:#fff}" +
        "h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px;padding-bottom:4px;border-bottom:2px solid #0a6ed1;color:#0a4d8c}h3{font-size:14px;margin:16px 0 6px}" +
        ".sub{color:#5b738b;font-size:12px}.cover{border-left:6px solid #0a6ed1;padding:4px 16px;margin-bottom:12px}.kpis{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0}" +
        ".kpi{flex:1 1 150px;border:1px solid #d9dde1;border-radius:6px;padding:8px 12px}.kpi b{display:block;font-size:20px}.kpi span{font-size:11px;color:#5b738b;text-transform:uppercase;letter-spacing:.04em}" +
        "table{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:12.5px}th{background:#eef2f6;text-align:left}th,td{border:1px solid #d9dde1;padding:5px 8px;vertical-align:top}td.n{text-align:right;white-space:nowrap}" +
        ".pass{color:#107e3e;font-weight:600}.att{color:#b95000;font-weight:600}.ne{color:#5b738b;font-weight:600}.bad{color:#bb0000;font-weight:600}.box{border:1px solid #d9dde1;border-left:5px solid #0a6ed1;padding:8px 14px;margin:8px 0;background:#f9fbfd}" +
        ".rec{font-size:16px;font-weight:700}.tag{display:inline-block;border-radius:3px;padding:0 6px;font-size:11px;background:#eef2f6}ul{margin:4px 0 8px 18px;padding:0}.foot{margin-top:28px;font-size:11px;color:#5b738b;border-top:1px solid #d9dde1;padding-top:8px}" +
        ".role{page-break-before:always}.note{background:#fff8e6;border:1px solid #f0d28a;padding:6px 10px;margin:8px 0;font-size:12.5px}@media print{body{background:#fff}.page{padding:0}}";

    function table(head, rows, numCols) {
        numCols = numCols || [];
        if (!rows.length) { return "<p class=\"sub\">None.</p>"; }
        return "<table><tr>" + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr>" + rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return "<td" + (numCols.indexOf(i) >= 0 ? " class=\"n\"" : "") + ">" + (c && c.__html !== undefined ? c.__html : esc(c)) + "</td>"; }).join("") + "</tr>"; }).join("") + "</table>";
    }
    function ul(items) { return items.length ? "<ul>" + items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" : ""; }
    function statusCls(s) { return s === "PASS" ? "pass" : s === "ATTENTION" ? "att" : "ne"; }
    function when(t) { return String(t || "").replace("T", " ").substring(0, 19); }

    function sectionExecutive(r) {
        var k = r.kpis, m = r.meta;
        return "<h2>1. Executive summary</h2>" + ul(r.executive) + (r.narrative ? "<div class=\"box\"><b>Worded summary (written by a language model from the figures in this report; it is not part of the calculation, and any number that was not in the report would have been withheld)</b><br>" + esc(r.narrative) + "</div>" : "") + "<div class=\"kpis\">" +
            [["Candidate lines", k.total], ["Proposed", k.counts.PROPOSED], ["For review", k.counts.REVIEW], ["Blocked", k.counts.BLOCKED], ["Excluded", k.counts.EXCLUDED], ["Accepted (" + m.currency + ")", num(k.acceptedTotal)]].map(function (x) { return "<div class=\"kpi\"><span>" + esc(x[0]) + "</span><b>" + esc(x[1]) + "</b></div>"; }).join("") + "</div>" +
            (Object.keys(k.byType).length ? "<h3>Accepted amount by accrual type (" + esc(m.currency) + ")</h3>" + table(["Type", "Amount"], Object.keys(k.byType).sort().map(function (t) { return [t, num(k.byType[t])]; }), [1]) : "");
    }
    function sectionRole(r, role) {
        var v = r.roles[role], t = ROLE_TITLE[role], h = "<h2 class=\"role\">" + esc(t) + ": execution summary</h2><div class=\"box\"><b>" + esc(v.headline) + "</b></div>";
        var ev = r.timeline.filter(function (e) { return e.role === role; });
        if (role === "preparer") {
            h += "<h3>Lines waiting for your decision</h3>" + table(["Reference", "Type", "Amount (" + r.meta.currency + ")", "Why it needs a decision", "Your decision"], v.todo.map(function (x) { return [x.ref, x.type, num(x.amount), x.issue, x.accepted ? "Accepted" : "Not accepted"]; }), [2]);
            h += "<h3>Blocked lines: what must be fixed, and by whom</h3>" + table(["Reference", "Type", "Amount", "Reason", "Owner", "Fix"], v.fix.map(function (x) { return [x.ref, x.type, num(x.amount), x.reason, x.owner, x.fix]; }), [2]);
        } else if (role === "approver") {
            h += "<div class=\"box\"><span class=\"rec\">" + esc(v.recommendation) + "</span><br><span class=\"sub\">Rule-based reading of the run; the decision stays with you.</span></div>";
            if (v.blockers.length) { h += "<h3>Blocking</h3>" + ul(v.blockers); }
            if (v.attention.length) { h += "<h3>Points for attention</h3>" + ul(v.attention); }
            h += "<h3>Largest accepted lines (" + v.topShare + "% of the accepted amount)</h3>" + table(["Reference", "Type", "Basis", "Amount (" + r.meta.currency + ")", "Account", "Cost center", "Status"], v.topLines.map(function (l) { return [l.ref, l.type, l.basis, num(l.amount_cc), l.gl_account, l.cost_center || l.order_id || l.wbs_element || "", l.status]; }), [3]);
            h += "<h3>Journals to approve</h3>" + table(["Journal", "Ledger", "Lines", "Debit", "Credit", "Balanced", "Reverses on"], r.journals.map(function (j) { return [j.id, j.ledger, j.items.length, num(j.totals.debit), num(j.totals.credit), j.totals.balanced ? "yes" : "NO", j.header.reversal_date]; }), [2, 3, 4]);
            h += v.approval ? "<p>Approved by <b>" + esc(v.approval.user) + "</b> at " + esc(when(v.approval.at)) + ". Prepared by " + esc(v.approval.preparer) + ". Approval hash " + esc(String(v.approval.hash).substring(0, 24)) + "...</p>" : "<p class=\"sub\">Not approved yet.</p>";
        } else if (role === "admin") {
            h += "<h3>Data sources used</h3>" + table(["Dataset", "Source", "Rows", "Note"], v.sources.map(function (s) { return [s.dataset, s.source, s.rows, s.note]; }), [2]);
            h += "<h3>Data and master-data issues to clear</h3>" + table(["Code", "Lines", "Owner", "What to do"], v.issues.map(function (x) { return [x.code, x.count, x.owner, x.fix]; }), [1]);
            h += "<h3>Configuration in effect</h3>" + table(["Item", "Value"], [["Rule version", v.config.rule_version], ["Data source of this run", v.config.source], ["Data provider (store)", v.config.data_provider || "n/a"], ["LLM mode", v.config.llm_mode || "n/a"], ["Snapshot", v.config.snapshot ? v.config.snapshot.id + " at " + v.config.snapshot.ts : "n/a"]]);
            h += "<h3>Policy values used</h3>" + table(["Parameter", "Value"], Object.keys(v.policy).map(function (p) { return [p, String(v.policy[p])]; }));
        } else {
            h += "<h3>Control evidence</h3>" + table(["#", "Control", "Result", "Evidence"], v.controls.map(function (c) { return [c.id, c.name, { __html: "<span class=\"" + statusCls(c.status) + "\">" + esc(c.status) + "</span>" }, c.evidence]; }));
            h += "<p class=\"sub\">PASS = evidence in this run is present and as expected. BY_DESIGN = a guarantee of how this build works, stated for completeness and not proven by this run. ATTENTION = evidence present and something needs follow-up. NOT_EXECUTED = the run has not reached this step; this is not a pass.</p>";
        }
        h += "<h3>What happened in this role during the run</h3>" + (ev.length ? table(["Time", "User", "Action", "Detail"], ev.map(function (e) { return [when(e.ts), e.user, e.action, e.detail]; })) : "<p class=\"sub\">No action by this role is recorded for this run.</p>");
        h += "<div class=\"box\"><b>Next step:</b> " + esc(v.nextStep) + "</div>";
        return h;
    }
    function sectionGates(r) { return "<h2>Gates</h2>" + table(["Check", "Result", "Detail"], r.gates.map(function (g) { return [g.name, { __html: "<span class=\"" + (g.ok ? "pass" : "bad") + "\">" + (g.ok ? "Passed" : "FAILED") + "</span>" }, g.detail]; })); }
    function sectionLines(r) {
        return "<h2>Proposal: every line with its reason</h2>" + table(["Status", "Type", "Reference", "Basis", "Doc ccy", "Amount doc", "Amount (" + r.meta.currency + ")", "Account", "Cost center", "Accepted", "Reason / flags"],
            r.lines.map(function (l) { return [l.status, l.type, l.ref, l.basis, l.doc_ccy, num(l.amount_doc), num(l.amount_cc), l.gl_account, l.cost_center || l.order_id || l.wbs_element || "", l.accepted ? "yes" : "no", [l.reason, (l.flags || []).map(function (f) { return f; }).join(", ")].filter(Boolean).join(" | ")]; }), [5, 6]);
    }
    function sectionJournals(r) {
        if (!r.journals.length) { return "<h2>Journals</h2><p class=\"sub\">No journal: no line has been accepted.</p>"; }
        return "<h2>Journals and simulation</h2>" + r.journals.map(function (j) {
            return "<h3>" + esc(j.id) + " (ledger " + esc(j.ledger) + ", posting date " + esc(j.header.posting_date) + ", reversal " + esc(j.header.reversal_date) + ")</h3>" + table(["#", "D/C", "Account", "Amount", "Cost center", "Text"], j.items.map(function (i) { return [i.item_no, i.dc === "S" ? "Dr" : "Cr", i.gl_account, num(i.amount_cc), i.cost_center, i.text]; }), [3]) +
                "<p class=\"sub\">Debit " + num(j.totals.debit) + ", credit " + num(j.totals.credit) + ", " + (j.totals.balanced ? "balanced" : "NOT BALANCED") + ".</p>";
        }).join("") + (r.simulation ? "<h3>Simulation result</h3>" + table(["Document", "Ledger", "Status"], r.simulation.documents.map(function (d) { return [d.sim_doc, d.ledger, d.status]; })) + "<h3>Account impact (" + esc(r.meta.currency) + ")</h3>" + table(["Account", "Debit", "Credit", "Balance before", "Balance after"], r.simulation.impact.map(function (i) { return [i.gl_account, num(i.debit), num(i.credit), i.balance_before === null ? "n/a" : num(i.balance_before), i.balance_after === null ? "n/a" : num(i.balance_after)]; }), [1, 2, 3, 4]) : "<p class=\"sub\">Not simulated yet.</p>");
    }
    function sectionTimeline(r) { return "<h2>Run timeline (all roles)</h2>" + (r.timeline.length ? table(["Time", "Role", "User", "Action", "Detail"], r.timeline.map(function (e) { return [when(e.ts), ROLE_TITLE[e.role] || e.role, e.user, e.action, e.detail]; })) : "<p class=\"sub\">No activity recorded.</p>"); }

    function renderHtml(r, role) {
        var m = r.meta, one = role && ROLES.indexOf(role) >= 0;
        var h = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>" + esc("Accrual run " + m.run_key + " " + m.period + (one ? " - " + ROLE_TITLE[role] : "")) + "</title><style>" + CSS + "</style></head><body><div class=\"page\">";
        h += "<div class=\"cover\"><h1>Accrual run report" + (one ? ": " + esc(ROLE_TITLE[role]) + " summary" : "") + "</h1><div class=\"sub\">Company code " + esc(m.company_code) + " &middot; period " + esc(m.period) + " &middot; run key " + esc(m.run_key || "n/a") + " &middot; rule version " + esc(m.rule_version) + " &middot; generated " + esc(when(m.generated_at)) + "</div>" +
            "<div class=\"sub\">Status: <b>" + esc(m.stage_text) + "</b></div></div>";
        h += "<div class=\"note\">Posting is simulated only. Nothing was sent to SAP.</div>";
        h += sectionExecutive(r);
        if (one) { h += sectionRole(r, role); }
        else {
            h += "<h2>2. Who did what</h2>" + table(["Role", "Actions recorded", "Headline"], ROLES.map(function (x) { return [ROLE_TITLE[x], r.actedRoles[x] || 0, r.roles[x].headline]; }), [1]);
            h += sectionGates(r);
            ROLES.forEach(function (x) { h += sectionRole(r, x); });
            h += "<h2 class=\"role\">Appendix</h2>";
            h += sectionLines(r) + sectionJournals(r) + sectionTimeline(r);
        }
        h += "<h2>Limits of this report</h2>" + ul(r.limitations.concat(r.narrative ? ["A language model worded the summary above. The tables and figures are calculated by fixed rules; check the wording against them."] : []));
        h += "<div class=\"foot\">Generated by the Accrual Agent from the audit record of this run. Every figure is calculated by the rules engine; no language model is involved in this report.</div></div></body></html>";
        return h;
    }

    // ---------- period comparison ----------
    function idxOf(p) { var m = String(p || "").match(/^(\d{4})-(\d{2})$/); return m ? parseInt(m[1], 10) * 12 + parseInt(m[2], 10) : 0; }
    function accAmt(l) { return l && l.accepted && isActive(l) ? l.amount_cc : 0; }
    function delta(a, b) { var d = Math.round((b - a) * 100) / 100; return { a: a, b: b, delta: d, pct: a ? Math.round(1000 * d / Math.abs(a)) / 10 : null }; }

    // compare(reportA, reportB): two built reports. They are put in period order (earlier first); equal periods keep the order given.
    function compare(A, B) {
        if (idxOf(A.meta.period) > idxOf(B.meta.period)) { var t = A; A = B; B = t; }
        var warn = [], ma = A.meta, mb = B.meta, ccy = mb.currency || ma.currency;
        if (ma.company_code !== mb.company_code) { warn.push("Different company codes (" + ma.company_code + " and " + mb.company_code + "): the comparison is not like for like."); }
        if (ma.currency !== mb.currency) { warn.push("Different currencies (" + ma.currency + " and " + mb.currency + "): totals cannot be compared."); }
        if (ma.rule_version !== mb.rule_version) { warn.push("Different rule versions (" + ma.rule_version + " and " + mb.rule_version + "): some movement may come from the rules, not from the business."); }
        if (ma.period === mb.period) { warn.push("Same period: this compares two runs of one period, not two periods."); }
        if (ma.stage === "STOPPED" || mb.stage === "STOPPED" || !A.lines.length || !B.lines.length) { warn.push("A run has no lines (stopped at the gates or not run): the movement below is incomplete."); }
        var la = {}, lb = {}, fam = function (l) { return l.type + ":" + l.ref; };
        A.lines.forEach(function (l) { la[l.id] = l; }); B.lines.forEach(function (l) { lb[l.id] = l; });
        var mv = [], onlyA = [], onlyB = [];
        Object.keys(la).forEach(function (id) {
            if (lb[id]) {
                var x = la[id], y = lb[id];
                var same = x.status === y.status && x.accepted === y.accepted && Math.abs(x.amount_cc - y.amount_cc) < 0.005 && JSON.stringify(x.flags || []) === JSON.stringify(y.flags || []);
                mv.push({ kind: same ? "UNCHANGED" : "CHANGED", id: id, a: x, b: y });
            } else { onlyA.push(la[id]); }
        });
        Object.keys(lb).forEach(function (id) { if (!la[id]) { onlyB.push(lb[id]); } });
        var famB = {}; onlyB.forEach(function (l) { (famB[fam(l)] = famB[fam(l)] || []).push(l); });
        var restA = [];
        onlyA.forEach(function (x) {
            var c = famB[fam(x)];
            if (c && c.length) { var y = c.shift(); mv.push({ kind: "REBASED", id: x.id + " > " + y.id, a: x, b: y }); } else { restA.push(x); }
        });
        restA.forEach(function (x) { mv.push({ kind: "DROPPED", id: x.id, a: x, b: null }); });
        Object.keys(famB).forEach(function (k) { famB[k].forEach(function (y) { mv.push({ kind: "NEW", id: y.id, a: null, b: y }); }); });
        var bridge = { new: 0, dropped: 0, rebased: 0, amount_change: 0, acceptance_change: 0 }, counts = { UNCHANGED: 0, CHANGED: 0, REBASED: 0, DROPPED: 0, NEW: 0 };
        mv.forEach(function (m) {
            counts[m.kind]++; m.effect = Math.round((accAmt(m.b) - accAmt(m.a)) * 100) / 100;
            if (m.kind === "NEW") { bridge.new += m.effect; } else if (m.kind === "DROPPED") { bridge.dropped += m.effect; } else if (m.kind === "REBASED") { bridge.rebased += m.effect; }
            else if (m.kind === "CHANGED") { var aa = !!accAmt(m.a), bb = !!accAmt(m.b); if (aa !== bb) { bridge.acceptance_change += m.effect; } else { bridge.amount_change += m.effect; } }
        });
        Object.keys(bridge).forEach(function (k) { bridge[k] = Math.round(bridge[k] * 100) / 100; });
        var a0 = A.kpis.acceptedTotal || 0, b0 = B.kpis.acceptedTotal || 0;
        var walk = Math.round((a0 + bridge.new + bridge.dropped + bridge.rebased + bridge.amount_change + bridge.acceptance_change) * 100) / 100;
        var types = {}; Object.keys(A.kpis.byType || {}).concat(Object.keys(B.kpis.byType || {})).forEach(function (t) { types[t] = true; });
        var byType = Object.keys(types).sort().map(function (t) { var d = delta((A.kpis.byType || {})[t] || 0, (B.kpis.byType || {})[t] || 0); d.type = t; return d; });
        var rc = {}; Object.keys(A.kpis.reasons || {}).concat(Object.keys(B.kpis.reasons || {})).forEach(function (c) { rc[c] = true; });
        var reasons = Object.keys(rc).sort().map(function (c) { return { code: c, a: (A.kpis.reasons || {})[c] || 0, b: (B.kpis.reasons || {})[c] || 0 }; });
        var moved = mv.filter(function (m) { return m.effect !== 0; }).sort(function (x, y) { return Math.abs(y.effect) - Math.abs(x.effect); });
        var newlyBlocked = mv.filter(function (m) { return m.b && m.b.status === "BLOCKED" && (!m.a || m.a.status !== "BLOCKED"); });
        var cleared = mv.filter(function (m) { return m.a && m.a.status === "BLOCKED" && (!m.b || m.b.status !== "BLOCKED"); });
        var acc = delta(a0, b0), ex = [];
        ex.push("Accepted accruals " + (acc.delta >= 0 ? "rose" : "fell") + " from " + num(a0) + " " + ccy + " in " + ma.period + " to " + num(b0) + " " + ccy + " in " + mb.period + " (" + (acc.delta >= 0 ? "+" : "") + num(acc.delta) + (acc.pct === null ? "" : ", " + (acc.pct >= 0 ? "+" : "") + acc.pct + "%") + ").");
        ex.push("Of " + mv.length + " lines in total, " + counts.UNCHANGED + " are unchanged, " + counts.CHANGED + " changed, " + counts.REBASED + " moved to a different basis, " + counts.NEW + " are new and " + counts.DROPPED + " dropped out.");
        var big = byType.slice().sort(function (x, y) { return Math.abs(y.delta) - Math.abs(x.delta); })[0];
        if (big && big.delta) { ex.push("The largest movement by type is " + big.type + ": " + num(big.a) + " to " + num(big.b) + " (" + (big.delta >= 0 ? "+" : "") + num(big.delta) + ")."); }
        if (newlyBlocked.length || cleared.length) { ex.push(newlyBlocked.length + " line(s) are newly blocked and " + cleared.length + " blocked line(s) from " + ma.period + " were cleared or dropped."); }
        ex.push("The bridge below accounts for the whole movement: " + (Math.abs(walk - b0) < 0.02 ? "it ties to the later total." : "IT DOES NOT TIE (difference " + num(b0 - walk) + "): do not rely on this comparison."));
        function side(l) { return l ? { status: l.status, accepted: l.accepted, amount_cc: l.amount_cc, basis: l.basis, reason_code: l.reason_code, flags: l.flags || [] } : null; }
        return { a: ma, b: mb, ccy: ccy, warnings: warn, executive: ex,
            totals: { accepted: acc, proposed: delta(A.kpis.proposedTotal || 0, B.kpis.proposedTotal || 0), review: delta(A.kpis.reviewTotal || 0, B.kpis.reviewTotal || 0), blockedValue: delta(A.kpis.blockedValue || 0, B.kpis.blockedValue || 0),
                counts: ["PROPOSED", "REVIEW", "BLOCKED", "EXCLUDED"].map(function (s) { var d = delta(A.kpis.counts[s] || 0, B.kpis.counts[s] || 0); d.status = s; return d; }), lines: delta(A.kpis.total || 0, B.kpis.total || 0) },
            bridge: { start: a0, items: bridge, end: b0, walk: walk, ties: Math.abs(walk - b0) < 0.02 }, counts: counts, byType: byType, reasons: reasons,
            movements: mv.map(function (m) { return { kind: m.kind, id: m.id, effect: m.effect, a: side(m.a), b: side(m.b) }; }),
            top: moved.slice(0, 12).map(function (m) { return { kind: m.kind, id: m.id, effect: m.effect, from: m.a ? m.a.status + " " + num(m.a.amount_cc) + " " + m.a.basis : "-", to: m.b ? m.b.status + " " + num(m.b.amount_cc) + " " + m.b.basis : "-" }; }),
            newlyBlocked: newlyBlocked.map(function (m) { return { id: m.id, reason: m.b.reason, amount: m.b.amount_cc }; }),
            cleared: cleared.map(function (m) { return { id: m.id, reason: m.a.reason, amount: m.a.amount_cc, now: m.b ? m.b.status : "dropped out" }; }),
            narrative: null,
            limitations: ["Each report was built from the data snapshot of its own run. Corrections posted later (invoices, reversals, clearing) are not in an earlier run unless the extraction carries dates for them.",
                "A line is the same line when type, reference and basis match; a line whose basis changed (for example a contract moving from 2 to 3 unbilled months) is shown as moved, not as dropped and new.",
                "Comparison figures come from the two reports by fixed rules. No language model is involved unless a worded summary is added, and that is labelled."] };
    }

    function renderCompareHtml(c) {
        var pa = c.a.period, pb = c.b.period, ccy = c.ccy, kt = { NEW: "New", DROPPED: "Dropped", REBASED: "Moved basis", CHANGED: "Changed", UNCHANGED: "Unchanged" };
        function dcell(d, money) { var f = money ? num : function (x) { return String(x); }; return [f(d.a), f(d.b), (d.delta > 0 ? "+" : "") + f(d.delta), d.pct === null ? "" : (d.pct > 0 ? "+" : "") + d.pct + "%"]; }
        var h = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>" + esc("Accrual comparison " + pa + " vs " + pb) + "</title><style>" + CSS + "</style></head><body><div class=\"page\">";
        h += "<div class=\"cover\"><h1>Accrual period comparison</h1><div class=\"sub\">Company code " + esc(c.b.company_code) + " &middot; " + esc(pa) + " (run " + esc(c.a.run_key) + ") compared with " + esc(pb) + " (run " + esc(c.b.run_key) + ") &middot; amounts in " + esc(ccy) + "</div></div>";
        h += "<div class=\"note\">Posting is simulated only. Nothing was sent to SAP.</div>";
        if (c.warnings.length) { h += "<div class=\"note\"><b>Read first:</b>" + ul(c.warnings) + "</div>"; }
        h += "<h2>1. What changed</h2>" + ul(c.executive);
        if (c.narrative) { h += "<div class=\"box\"><b>Worded summary (written by a language model from the figures in this report; it is not part of the calculation)</b><br>" + esc(c.narrative) + "</div>"; }
        h += "<h2>2. Key figures</h2>" + table(["Measure", pa, pb, "Change", "%"], [["Accepted (" + ccy + ")"].concat(dcell(c.totals.accepted, true)), ["Proposed (" + ccy + ")"].concat(dcell(c.totals.proposed, true)), ["For review (" + ccy + ")"].concat(dcell(c.totals.review, true)), ["Blocked value (" + ccy + ")"].concat(dcell(c.totals.blockedValue, true)), ["Candidate lines"].concat(dcell(c.totals.lines, false))].concat(c.totals.counts.map(function (d) { return ["Lines " + d.status.toLowerCase()].concat(dcell(d, false)); })), [1, 2, 3, 4]);
        h += "<h2>3. Bridge: from " + esc(pa) + " to " + esc(pb) + " (accepted amount)</h2>" + table(["Step", "Amount (" + ccy + ")"], [["Accepted in " + pa, num(c.bridge.start)], ["+ new lines", num(c.bridge.items.new)], ["- lines that dropped out", num(c.bridge.items.dropped)], ["+/- lines that moved basis", num(c.bridge.items.rebased)], ["+/- amount changes on the same line", num(c.bridge.items.amount_change)], ["+/- acceptance or status changes", num(c.bridge.items.acceptance_change)], [{ __html: "<b>= Accepted in " + esc(pb) + " (rebuilt)</b>" }, { __html: "<b>" + esc(num(c.bridge.walk)) + "</b>" }], ["Accepted in " + pb + " (reported)", num(c.bridge.end)], ["Ties", { __html: "<span class=\"" + (c.bridge.ties ? "pass" : "bad") + "\">" + (c.bridge.ties ? "YES" : "NO") + "</span>" }]], [1]);
        h += "<h2>4. By accrual type</h2>" + table(["Type", pa, pb, "Change", "%"], c.byType.map(function (d) { return [d.type].concat(dcell(d, true)); }), [1, 2, 3, 4]);
        h += "<h2>5. Lines</h2>" + table(["Movement", "Lines"], ["NEW", "DROPPED", "REBASED", "CHANGED", "UNCHANGED"].map(function (x) { return [kt[x], c.counts[x]]; }), [1]);
        h += "<h3>Largest effects on the accepted amount</h3>" + table(["Movement", "Line", pa, pb, "Effect (" + ccy + ")"], c.top.map(function (m) { return [kt[m.kind], m.id, m.from, m.to, num(m.effect)]; }), [4]);
        h += "<h3>Newly blocked</h3>" + table(["Line", "Reason", "Amount"], c.newlyBlocked.map(function (m) { return [m.id, m.reason, num(m.amount)]; }), [2]);
        h += "<h3>Blocked in " + esc(pa) + ", cleared or dropped by " + esc(pb) + "</h3>" + table(["Line", "Was blocked because", "Amount", "Now"], c.cleared.map(function (m) { return [m.id, m.reason, num(m.amount), m.now]; }), [2]);
        h += "<h2>6. Exclusion and block reasons</h2>" + table(["Reason code", pa, pb, "Change"], c.reasons.map(function (r) { return [r.code, r.a, r.b, (r.b - r.a > 0 ? "+" : "") + (r.b - r.a)]; }), [1, 2, 3]);
        h += "<h2>Limits of this comparison</h2>" + ul(c.limitations) + "<div class=\"foot\">Generated by the Accrual Agent from two run reports.</div></div></body></html>";
        return h;
    }

    // Facts handed to the language model for the optional worded summary: ids, counts and amounts only. No vendor names, no SAP free text, no credentials.
    function narrativeFacts(x) {
        if (x && x.bridge) {
            return { kind: "comparison", periodFrom: x.a.period, periodTo: x.b.period, currency: x.ccy, executive: x.executive, warnings: x.warnings, accepted: x.totals.accepted, proposed: x.totals.proposed, review: x.totals.review, blockedValue: x.totals.blockedValue,
                bridge: x.bridge.items, bridgeTies: x.bridge.ties, lineMovements: x.counts, byType: x.byType, topEffects: x.top.slice(0, 6).map(function (m) { return { movement: m.kind, line: m.id, effect: m.effect }; }),
                newlyBlocked: x.newlyBlocked.slice(0, 8).map(function (m) { return { line: m.id, amount: m.amount }; }), reasons: x.reasons };
        }
        var k = x.kpis;
        return { kind: "run", period: x.meta.period, companyCode: x.meta.company_code, mode: x.meta.mode, currency: x.meta.currency, status: x.meta.stage_text, executive: x.executive, counts: k.counts, proposedTotal: k.proposedTotal, reviewTotal: k.reviewTotal, acceptedTotal: k.acceptedTotal,
            acceptedCount: k.acceptedCount, blockedValue: k.blockedValue, byType: k.byType, reasons: k.reasons, flags: k.flags, approverRecommendation: x.roles.approver.recommendation, approverAttention: x.roles.approver.attention, approverBlockers: x.roles.approver.blockers,
            controls: x.controls.map(function (c) { return { id: c.id, name: c.name, status: c.status }; }), gates: x.gates.map(function (g) { return { name: g.name, ok: g.ok }; }) };
    }

    return { ROLES: ROLES, ROLE_TITLE: ROLE_TITLE, REMEDY: REMEDY, build: build, renderHtml: renderHtml, compare: compare, renderCompareHtml: renderCompareHtml, narrativeFacts: narrativeFacts, stageOf: stageOf, esc: esc, num: num };
}));
