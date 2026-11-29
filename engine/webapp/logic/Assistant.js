/*
 * Ask-box assistant: turns a typed question into an answer plus an optional action. Pure rules, no model, no network.
 * It only READS the current run (lines, gates, policy) and proposes actions; the controller applies them under the role rules.
 * It never computes an amount: every number it quotes comes from a line the engine already calculated.
 */
(function (root, factory) {
    if (typeof sap !== "undefined" && sap.ui && sap.ui.define) { sap.ui.define([], factory); }
    else { module.exports = factory(); }
}(this, function () {
    "use strict";
    function NUM(n, c) { return (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (c ? " " + c : ""); }

    function findLines(lines, text) {
        var t = String(text), out = [];
        var ref = t.match(/\b(\d{6,}(?:\/\d+)?|ses[\w-]*\d[\w-]*|ctr[\w-]*\d[\w-]*|est[\w-]*\d[\w-]*)\b/i);
        var ln = t.match(/\bline\s*#?\s*(\d+)\b/i);
        if (ref) { var r = ref[1].toLowerCase(); out = lines.filter(function (l) { return String(l.ref).toLowerCase().indexOf(r) >= 0; }); }
        if (!out.length && ln) { var n = parseInt(ln[1], 10); if (lines[n - 1]) { out = [lines[n - 1]]; } }
        return out;
    }
    function distinctRefs(h) { var seen = {}, out = []; h.forEach(function (l) { var k = l.type + " " + l.ref; if (!seen[k]) { seen[k] = true; out.push(l.ref); } }); return out; }
    function describe(l, cc) {
        var parts = [l.type + " " + l.ref + " (" + l.status + ")"];
        parts.push("Basis: " + l.basis + (l.detail ? ". " + l.detail : ""));
        if (l.status === "EXCLUDED" || l.status === "BLOCKED") { parts.push("Reason: " + (l.reason || l.reason_code)); }
        else { parts.push("Amount " + NUM(l.amount_cc, cc) + (l.doc_ccy && l.doc_ccy !== cc ? " (document " + NUM(l.amount_doc, l.doc_ccy) + ")" : "") + ". " + (l.reason || "")); }
        if (l.flags && l.flags.length) { parts.push("Flags: " + l.flags.join(", ")); }
        return parts.join("\n");
    }
    function group(lines, status) { return lines.filter(function (l) { return l.status === status; }); }
    function help() {
        return "Try: accrue November 2026 for company code 1000 | why is PO 4500001002 accrued | exclude line 3 | what if the threshold is 500 | what is blocked | top 5 | summary | why did it stop | open control center.";
    }

    /* ctx: { hasRun, lines, policy, gates, period, role, approval, kpi } */
    function answer(text, ctx) {
        var t = String(text || "").toLowerCase().trim(), lines = ctx.lines || [], cc = (ctx.policy || {}).company_currency || "";
        function res(a, tools, action) { return { answer: a, tools: tools || [], action: action || null }; }
        if (!t) { return res(help(), []); }
        if (/\b(post|book|execute)\b/.test(t) && !/\bsimulat/.test(t) && !/\bwhy\b/.test(t)) {
            return res("I do not post. I prepare the accruals and simulate the posting; a real posting is outside this build. The gates, the approval and the segregation of duties are enforced by the program and cannot be bypassed from the ask box. You can approve and simulate from the Journal tab.", ["policy check: posting disabled"], { type: "goto", tab: "journal" });
        }
        if (/\b(control center|admin|mcp|hosting|settings|configure|connection)\b/.test(t)) { return res("Opening the Control Center (Finance admin role).", ["navigate"], { type: "goto", tab: "admin" }); }
        if (/\b(audit|run record)\b/.test(t)) { return res("Opening the audit record.", ["navigate"], { type: "goto", tab: "audit" }); }
        if (/threshold/.test(t) && /(what if|set|change|is|to|of)/.test(t)) {
            var v = t.match(/(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/);
            if (v) { v = [v[0], v[1].replace(/,/g, "")]; }
            if (!v) { return res("Tell me the value, for example: what if the threshold is 500.", []); }
            if (!ctx.hasRun) { return res("Run the agent first, then I can re-run it with another threshold.", []); }
            return res("Re-running on the same data with line threshold " + v[1] + ". Nothing is saved to the source.", ["read policy.line_threshold", "re-run engine on cached data"], { type: "policy", key: "line_threshold", value: v[1] });
        }
        if (/\b(accrue|run|prepare|start)\b/.test(t) && !findLines(lines, t).length) { return res("Starting the run.", ["parse request", "load data", "gates", "calculate"], { type: "run" }); }
        if (/\b(exclude|drop|remove|skip)\b/.test(t)) {
            if (!ctx.hasRun) { return res("Run the agent first.", []); }
            var h = findLines(lines, t);
            if (!h.length) { return res("Which line? Use the reference (for example 4500001002/10) or 'line 3'.", []); }
            var refsE = distinctRefs(h); if (refsE.length > 1) { return res(refsE.length + " items match that text (" + refsE.slice(0, 5).join(", ") + (refsE.length > 5 ? ", ..." : "") + "). Give the full reference so that I exclude the right one.", ["find line"]); }
            if (h.length > 1) { return res("Excluding all " + h.length + " lines of " + h[0].type + " " + h[0].ref + " from the journal (preparer action; any approval is withdrawn).", ["find lines", "set accepted = false"], { type: "accept", id: h[0].id, ids: h.map(function (x) { return x.id; }), value: false }); }
            return res("Excluding " + h[0].type + " " + h[0].ref + " from the journal (preparer action; any approval is withdrawn).", ["find line", "set accepted = false"], { type: "accept", id: h[0].id, value: false });
        }
        if (/\b(accept|include|add back)\b/.test(t)) {
            var h2 = findLines(lines, t);
            if (!h2.length) { return res("Which line? Use the reference or 'line 3'.", []); }
            var refsA = distinctRefs(h2); if (refsA.length > 1) { return res(refsA.length + " items match that text (" + refsA.slice(0, 5).join(", ") + (refsA.length > 5 ? ", ..." : "") + "). Give the full reference.", ["find line"]); }
            var notOk = h2.filter(function (x) { return x.status !== "PROPOSED" && x.status !== "REVIEW"; });
            if (notOk.length) { return res("I cannot accept " + notOk[0].type + " " + notOk[0].ref + ": it is " + notOk[0].status + " (" + (notOk[0].reason || notOk[0].reason_code || "no reason given") + "). Fix the cause in the source data and run again.", ["find line", "check status: not acceptable"]); }
            return res("Accepting " + h2[0].type + " " + h2[0].ref + " (only possible if the engine proposed it).", ["find line", "set accepted = true"], { type: "accept", id: h2[0].id, value: true });
        }
        var hit = findLines(lines, t);
        if (hit.length) {
            return res(hit.slice(0, 3).map(function (l) { return describe(l, cc); }).join("\n\n"), ["find line by reference", "read calculation basis", "read reason and flags"], { type: "open", id: hit[0].id });
        }
        if (!ctx.hasRun && /\b(summary|total|blocked|review|excluded|gate|largest|top|status|why)\b/.test(t)) { return res("There is no run yet. Press Run agent, or ask: accrue November 2026 for company code 1000.", []); }
        if (/\b(gate|gates|stopped|stop|status)\b/.test(t)) {
            var g = ctx.gates || []; if (!g.length) { return res("No gates were evaluated yet.", []); }
            return res(g.map(function (x) { return (x.ok ? "Passed: " : "STOPPED: ") + x.name + ". " + x.detail; }).join("\n"), ["read gate results"], { type: "goto", tab: "run" });
        }
        if (/\bblocked\b/.test(t)) { var b = group(lines, "BLOCKED"); return res(b.length ? b.length + " blocked line(s):\n" + b.map(function (l) { return "- " + l.type + " " + l.ref + ": " + (l.reason || l.reason_code); }).join("\n") : "No lines are blocked.", ["filter status = BLOCKED"], b.length ? { type: "filter", value: "OUT" } : null); }
        if (/\bexcluded\b/.test(t)) { var e = group(lines, "EXCLUDED"); return res(e.length ? e.length + " excluded line(s):\n" + e.slice(0, 12).map(function (l) { return "- " + l.type + " " + l.ref + ": " + (l.reason || l.reason_code); }).join("\n") : "No lines are excluded.", ["filter status = EXCLUDED"], e.length ? { type: "filter", value: "OUT" } : null); }
        if (/\breview\b/.test(t)) { var r = group(lines, "REVIEW"); return res(r.length ? r.length + " line(s) need review:\n" + r.map(function (l) { return "- " + l.type + " " + l.ref + ": " + NUM(l.amount_cc, cc) + ". " + (l.reason || ""); }).join("\n") : "Nothing needs review.", ["filter status = REVIEW"], r.length ? { type: "filter", value: "REVIEW" } : null); }
        if (/\b(largest|biggest|top)\b/.test(t)) {
            var n = parseInt((t.match(/\btop\s*(\d+)/) || [])[1] || "5", 10);
            var big = lines.filter(function (l) { return l.status === "PROPOSED" || l.status === "REVIEW"; }).sort(function (a, b2) { return Math.abs(b2.amount_cc) - Math.abs(a.amount_cc); }).slice(0, n);
            return res(big.length ? "Largest " + big.length + " line(s):\n" + big.map(function (l) { return "- " + l.type + " " + l.ref + ": " + NUM(l.amount_cc, cc); }).join("\n") : "No proposed lines.", ["sort lines by absolute amount"]);
        }
        if (/\b(summary|total|how much|overview)\b/.test(t)) {
            var k = ctx.kpi || {};
            return res("Proposed " + (k.proposed || "0") + " " + (k.ccy || "") + " in " + (k.proposedCount || 0) + " line(s); review " + (k.review || "0") + " in " + (k.reviewCount || 0) + "; excluded " + (k.excludedCount || 0) + "; blocked " + (k.blockedCount || 0) + ". Accepted total " + (k.accepted || "0") + " " + (k.ccy || "") + " in " + (k.acceptedCount || 0) + " line(s).", ["read run summary"]);
        }
        if (/\bapprov/.test(t)) { return res(ctx.approval ? "Approved by " + ctx.approval.user + "." : "Approval needs the Approver role and a different person than the preparer. Open the Journal tab.", ["read approval state"], { type: "goto", tab: "journal" }); }
        if (/\bsimulat/.test(t)) { return res("Simulation needs an approved journal. Open the Journal tab.", ["read approval state"], { type: "goto", tab: "journal" }); }
        var r = res("I did not understand that. " + help(), []); r.unknown = true; return r;
    }
    /* Facts for the optional language model: only what the engine already computed, no vendor names, no free text from SAP, at most 40 lines. */
    function buildFacts(ctx) {
        var all = (ctx.lines || []).slice().sort(function (a, b) { return Math.abs(b.amount_cc || 0) - Math.abs(a.amount_cc || 0); });
        var k = ctx.kpi || {}, lines = all.slice(0, 40);
        var safeRef = function (r) { return /^[A-Za-z0-9\/_.:-]{1,40}$/.test(String(r)) ? String(r) : "[reference withheld]"; };   // customer-defined text is not handed to the model
        return {
            totalLines: all.length, omittedLines: all.length - lines.length, truncated: all.length > lines.length,
            period: ctx.period, currency: (ctx.policy || {}).company_currency || "",
            kpi: { proposedTotal: k.proposed, proposedCount: k.proposedCount, reviewTotal: k.review, reviewCount: k.reviewCount, excludedCount: k.excludedCount, blockedCount: k.blockedCount, acceptedTotal: k.accepted, acceptedCount: k.acceptedCount },
            gates: (ctx.gates || []).map(function (g) { return { name: g.name || g.id, status: g.status || (g.ok === true ? "PASSED" : g.ok === false ? "FAILED" : ""), text: g.text || g.message || g.detail || "" }; }),
            lines: lines.map(function (l) { return { id: l.id, type: l.type, ref: safeRef(l.ref), status: l.status, amountCc: l.amount_cc, docCcy: l.doc_ccy, basis: l.basis, reasonCode: l.reason_code || "", reason: l.reason || "", flags: l.flags || [] }; })
        };
    }
    return { answer: answer, findLines: findLines, describe: describe, help: help, buildFacts: buildFacts };
}));
