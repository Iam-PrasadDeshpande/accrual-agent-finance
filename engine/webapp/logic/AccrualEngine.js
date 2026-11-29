/*
 * Accrual engine: pure functions, no network, no UI. All amounts are computed here in code.
 * Works in the browser (as a UI5 module) and in Node (for tests: node tests/engine.test.js).
 * Month-end accruals only. Year-end periods are gated unless policy.year_end_same_as_month_end is true.
 */
(function (root, factory) {
    if (typeof sap !== "undefined" && sap.ui && sap.ui.define) { sap.ui.define([], factory); }
    else { module.exports = factory(); }
}(this, function () {
    "use strict";
    var RULE_VERSION = "2026.1";
    // Currency decimals other than 2 (ISO 4217 as kept in SAP table TCURX). Replace with the extracted TCURX when it is available.
    var NO_DECIMALS = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, XOF: 0, XAF: 0, XPF: 0, UGX: 0, PYG: 0, RWF: 0, BIF: 0, DJF: 0, GNF: 0, KMF: 0, VUV: 0, HUF: 2,
        KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3, LYD: 3, IQD: 3 };

    // ---------- helpers ----------
    function dec(ccy) { return Object.prototype.hasOwnProperty.call(NO_DECIMALS, ccy) ? NO_DECIMALS[ccy] : 2; }
    function round(x, d) { var f = Math.pow(10, d); var s = x < 0 ? -1 : 1; return s * Math.round(Math.abs(x) * f + 1e-9) / f; }
    function minor(x, d) { return Math.round(x * Math.pow(10, d)); }
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    function ym(period) { var p = String(period).split("-"); return { y: parseInt(p[0], 10), m: parseInt(p[1], 10) }; }
    function idx(period) { var p = ym(period); return p.y * 12 + (p.m - 1); }
    function periodOfDate(d) { return String(d).substring(0, 7); }
    function periodAt(i) { return Math.floor(i / 12) + "-" + ("0" + ((i % 12) + 1)).slice(-2); }
    function lastDay(period) { var p = ym(period); return new Date(Date.UTC(p.y, p.m, 0)).getUTCDate(); }
    function postingDate(period) { var p = ym(period); return p.y + "-" + pad(p.m) + "-" + pad(lastDay(period)); }
    function nextPeriod(period) { var p = ym(period); return p.m === 12 ? (p.y + 1) + "-01" : p.y + "-" + pad(p.m + 1); }
    function prevPeriod(period) { var p = ym(period); return p.m === 1 ? (p.y - 1) + "-12" : p.y + "-" + pad(p.m - 1); }
    function reversalDate(period) { return nextPeriod(period) + "-01"; }
    function byKey(rows, fn) { var o = {}; (rows || []).forEach(function (r) { o[fn(r)] = r; }); return o; }
    function sortKeys(v) {
        if (Array.isArray(v)) { return v.map(sortKeys); }
        if (v && typeof v === "object") { var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = sortKeys(v[k]); }); return o; }
        return v;
    }
    function canonical(v) { return JSON.stringify(sortKeys(v)); }

    // ---------- the ask box (no model needed) ----------
    var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    function parseAsk(text, defaults) {
        var t = String(text || "").toLowerCase(); var out = { period: defaults.period, companyCode: defaults.companyCode, mode: defaults.mode };
        var m = t.match(/(20\d{2})-(0[1-9]|1[0-2])/);
        if (m) { out.period = m[1] + "-" + m[2]; }
        else {
            for (var i = 0; i < MONTHS.length; i++) {
                var re = new RegExp("\\b" + MONTHS[i] + "[a-z]*\\.?\\s*,?\\s*(20\\d{2})");
                var mm = t.match(re);
                if (mm) { out.period = mm[1] + "-" + pad(i + 1); break; }
            }
        }
        var c = t.match(/company(?:\s+code)?\s*[:=]?\s*(\d{4})/); if (c) { out.companyCode = c[1]; }
        if (/\bassist/.test(t)) { out.mode = "Assisted"; } if (/\brules\b/.test(t)) { out.mode = "Rules"; }
        out.wantsPost = /\b(post|book|execute)\b/.test(t);
        return out;
    }

    // ---------- gates ----------
    function runGates(policy, ps, glRows, now) {
        var checks = [];
        var open = ps && ps.status === "OPEN";
        checks.push({ id: "period_open", name: "Period is open", ok: !!open, detail: ps ? "Period " + ps.period + " is " + ps.status : "No period status returned" });
        var yeEnd = ps && (ps.is_year_end || ps.is_special);
        var yeOk = !yeEnd || !!policy.year_end_same_as_month_end;
        checks.push({ id: "year_end", name: "Month-end only (year-end on hold)", ok: yeOk, detail: yeEnd ? "Year-end or special period: accruals are on hold unless finance confirms year-end is handled like month-end" : "Regular month-end period" });
        var fresh = false, fdetail = "Snapshot time not provided: freshness cannot be shown, so the data does not count as fresh";
        if (ps && ps.snapshot_ts) {
            var ageH = (now.getTime() - new Date(ps.snapshot_ts).getTime()) / 3600000;
            if (isNaN(ageH)) { fdetail = "Snapshot time '" + ps.snapshot_ts + "' is not a valid date-time"; }
            else if (ageH < -0.1) { fdetail = "Snapshot " + (ps.snapshot_id || "") + " is dated " + round(-ageH, 1) + " hours in the future (clock skew or wrong extract)"; }
            else { fresh = ageH <= (policy.freshness_hours || 36); fdetail = "Snapshot " + (ps.snapshot_id || "") + " is " + round(ageH, 1) + " hours old (limit " + (policy.freshness_hours || 36) + ")"; }
        }
        checks.push({ id: "fresh", name: "Data is fresh", ok: fresh, detail: fdetail });
        var worst = 0, bad = [];
        (glRows || []).forEach(function (g) { var d = Math.abs((g.balance_cc || 0) - (g.open_item_total_cc || 0)); if (d > (policy.tie_out_tolerance || 0)) { bad.push(g.gl_account + " off by " + round(d, 2)); } if (d > worst) { worst = d; } });
        checks.push({ id: "tie_out", name: "Accrual balances tie to open items", ok: bad.length === 0 && !!(glRows && glRows.length), detail: bad.length ? bad.join("; ") : (glRows && glRows.length ? "All " + glRows.length + " accrual accounts tie (tolerance " + (policy.tie_out_tolerance || 0) + ")" : "No accrual account rows returned") });
        return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
    }

    // ---------- candidates ----------
    function refKey(type, ref, basis) { return type + ":" + ref + ":" + basis; }
    function baseCandidate(type, ref, basis, row, amountDoc, ccy, extra) {
        var c = { type: type, ref: ref, basis: basis, vendor_id: row.vendor_id || "", material_group: row.material_group || "", text: row.item_text || row.description || "",
            amount_doc: amountDoc, doc_ccy: ccy, gl_account: row.gl_account || "", cost_center: row.cost_center || "", order_id: row.order_id || "", wbs_element: row.wbs_element || "",
            profit_center: row.profit_center || "", status: "PROPOSED", reason_code: "", reason: "", flags: [], accepted: true };
        c.id = refKey(type, ref, basis); c.ref_key = c.id;
        if (extra) { Object.keys(extra).forEach(function (k) { c[k] = extra[k]; }); }
        return c;
    }
    function exclude(c, code, why) { c.status = "EXCLUDED"; c.reason_code = code; c.reason = why; c.accepted = false; return c; }

    function buildRawCandidates(data, policy, period) {
        var out = [], stats = { closed_ignored: 0 };
        var skipGrir = (policy.grir_treatment || "SKIP") === "SKIP";
        var pdate = postingDate(period);
        // D-06: only rows of the run's company code are accrued; rows of another company code are counted and left out
        var mine = function (r) { if (!r.company_code || !policy.company_code || r.company_code === policy.company_code) { return true; } stats.other_company = (stats.other_company || 0) + 1; return false; };
        data = Object.assign({}, data, { poItems: (data.poItems || []).filter(mine), serviceEntrySheets: (data.serviceEntrySheets || []).filter(mine), grirItems: (data.grirItems || []).filter(mine), contracts: (data.contracts || []).filter(mine) });
        (data.poItems || []).forEach(function (it) {
            if (it.deleted || it.final_invoice) { stats.closed_ignored++; return; }
            var unit = (it.net_price || 0) / (it.price_unit || 1); var ref = it.po_number + "/" + it.item;
            var recOpen = (it.gr_qty || 0) - (it.invoiced_qty || 0);
            // delivery_complete only says that nothing more will ARRIVE; goods received and not yet invoiced are still a liability
            if (it.delivery_complete && recOpen <= 0) { stats.closed_ignored++; return; }
            if (recOpen > 0) {
                var c1 = baseCandidate("PO", ref, "RECEIVED_NOT_INVOICED", it, recOpen * unit, it.doc_currency, { detail: recOpen + " " + (it.uom || "") + " received, not invoiced" });
                if (it.expense_recognised_at_gr && skipGrir) { exclude(c1, "EXPENSE_IN_PNL", "Expense already recognised through the goods receipt (GR/IR treatment is SKIP)"); }
                out.push(c1);
            }
            var due = (it.scheduled_qty_due || 0) - Math.max(it.gr_qty || 0, it.invoiced_qty || 0);
            if (due > 0 && !it.delivery_complete) { out.push(baseCandidate("PO", ref, "DUE_NOT_RECEIVED", it, due * unit, it.doc_currency, { detail: due + " " + (it.uom || "") + " due, not received" })); }
        });
        (data.serviceEntrySheets || []).forEach(function (s) {
            if (s.status !== "ACCEPTED") { return; }
            var v = (s.accepted_value || 0) - (s.invoiced_value || 0); if (v <= 0) { return; }
            var c = baseCandidate("SES", s.ses_number + "/" + s.item, "ACCEPTED_NOT_INVOICED", s, v, s.doc_currency, { detail: "Accepted " + s.accepted_value + ", invoiced " + s.invoiced_value });
            if (s.posted_to_grir && skipGrir) { exclude(c, "EXPENSE_IN_PNL", "Expense already recognised through the service entry (GR/IR treatment is SKIP)"); }
            out.push(c);
        });
        if (!skipGrir) {
            (data.grirItems || []).forEach(function (g) {
                var v = (g.gr_value || 0) - (g.invoice_value || 0); if (v <= 0) { return; }
                out.push(baseCandidate("GRIR", g.po_number + "/" + g.item, "GR_NOT_INVOICED", { gl_account: "" }, v, g.doc_currency, { reclass: true, detail: "Reclassify GR/IR to accrued liabilities" }));
            });
        }
        if (!skipGrir) {
            var covered = {}; out.forEach(function (c) { if (c.type === "GRIR") { covered["PO:" + c.ref] = true; } });
            out.forEach(function (c) { if (c.type === "PO" && c.basis === "RECEIVED_NOT_INVOICED" && covered["PO:" + c.ref] && c.status !== "EXCLUDED") { exclude(c, "COVERED_BY_GRIR", "The GR/IR reclassification line of this item already covers the goods received and not invoiced"); } });
        }
        (data.contracts || []).forEach(function (k) {
            if (!k.active) { return; }
            if (k.start_date && String(k.start_date).substring(0, 10) > pdate) { return; }
            var throughIdx = idx(period), partial = 0;
            if (k.end_date) { var eIdx = idx(periodOfDate(k.end_date)); if (eIdx < throughIdx) { throughIdx = eIdx; } }
            var lastIdx = k.last_invoiced_through ? idx(periodOfDate(k.last_invoiced_through)) : (k.start_date ? idx(periodOfDate(k.start_date)) - 1 : throughIdx - 1);
            var months = throughIdx - lastIdx; if (months <= 0) { return; }
            var amount = (k.monthly_fee || 0) * months;
            if (policy.prorate_partial && k.start_date && periodOfDate(k.start_date) === periodAt(lastIdx + 1)) {
                var sd = parseInt(String(k.start_date).substring(8, 10), 10), dim = new Date(Date.UTC(ym(periodOfDate(k.start_date)).y, ym(periodOfDate(k.start_date)).m, 0)).getUTCDate();
                if (sd > 1) { amount = (k.monthly_fee || 0) * (months - 1) + (k.monthly_fee || 0) * (dim - sd + 1) / dim; }
            }
            var c = baseCandidate("CONTRACT", k.contract_id, months + "M_UNBILLED", k, amount, k.doc_currency, { detail: months + " month(s) unbilled at " + k.monthly_fee });
            out.push(c);
        });
        var hist = {};
        (data.estimateHistory || []).forEach(function (h) { (hist[h.scope_id] = hist[h.scope_id] || []).push(h); });
        var allow = {}; (data.estimateAllowlist || []).forEach(function (a) { allow[a.scope_id] = true; });
        (data.estimateScopes || []).forEach(function (s) {
            if (!allow[s.scope_id]) { stats.estimate_not_allowed = (stats.estimate_not_allowed || 0) + 1; return; }
            var rows = (hist[s.scope_id] || []).filter(function (h) { return idx(h.period) < idx(period); }).sort(function (a, b) { return idx(a.period) - idx(b.period); });
            var look = policy.estimate_lookback || 6; rows = rows.slice(-look);
            if (!rows.length) { return; }
            var mean = rows.reduce(function (a, h) { return a + h.amount; }, 0) / rows.length;
            var season = 1; try { var sj = s.seasonality_json ? JSON.parse(s.seasonality_json) : {}; var sv = sj[String(ym(period).m)]; season = (typeof sv === "number" && sv >= 0) ? sv : 1; } catch (e) { season = 1; }
            var amount = mean * season; var rng = policy.estimate_range === undefined ? 0.15 : policy.estimate_range;
            var c = baseCandidate("ESTIMATE", s.scope_id, "HISTORY_AVG_x_SEASON", s, amount, s.doc_currency, {
                estimate: { method: "HISTORY_AVG_x_SEASON", base: round(mean, 2), seasonality: season, months_used: rows.length, low: round(amount * (1 - rng), 2), high: round(amount * (1 + rng), 2), confidence: rows.length >= 6 ? "MEDIUM" : "LOW" },
                detail: "Average of last " + rows.length + " months " + round(mean, 2) + " x seasonality " + season });
            c.status = "REVIEW"; c.accepted = false; c.flags.push("ESTIMATE_NEEDS_REVIEW"); out.push(c);
        });
        return { candidates: out, stats: stats };
    }

    var lastRateDate = "";   // date of the rate the last findRate call used (for the stale-rate check)
    function findRate(fx, from, to, type, date) {
        lastRateDate = "";
        if (from === to) { return 1; }
        var best = null;
        (fx || []).forEach(function (r) { if (r.from_ccy === from && r.to_ccy === to && r.rate_type === type && r.rate > 0 && String(r.valid_date).substring(0, 10) <= date) { if (!best || r.valid_date > best.valid_date) { best = r; } } });
        if (best) { lastRateDate = String(best.valid_date).substring(0, 10); return best.rate; }
        // try the inverse
        (fx || []).forEach(function (r) { if (r.from_ccy === to && r.to_ccy === from && r.rate_type === type && r.rate > 0 && String(r.valid_date).substring(0, 10) <= date) { if (!best || r.valid_date > best.valid_date) { best = r; } } });
        if (best && best.rate) { lastRateDate = String(best.valid_date).substring(0, 10); }
        return best && best.rate ? 1 / best.rate : null;
    }
    function ageDays(isoDate, onDate) { return Math.round((new Date(onDate + "T00:00:00Z").getTime() - new Date(isoDate + "T00:00:00Z").getTime()) / 86400000); }

    function suggestCostCenter(c, history) {
        var count = {};
        (history || []).forEach(function (h) { if (h.cost_center && h.vendor_id && h.vendor_id === c.vendor_id && (!c.material_group || h.material_group === c.material_group)) { count[h.cost_center] = (count[h.cost_center] || 0) + 1; } });
        var best = null; Object.keys(count).forEach(function (k) { if (!best || count[k] > count[best]) { best = k; } });
        return best ? { cost_center: best, evidence: count[best] + " prior accrual(s) for this vendor" } : null;
    }

    // ---------- the pipeline over candidates ----------
    function buildLines(data, policy, period, mode, snapshotId) {
        var raw = buildRawCandidates(data, policy, period); var lines = raw.candidates; var cc = policy.company_currency, gc = policy.global_currency;
        var pdate = postingDate(period), prev = prevPeriod(period);
        var amap = byKey(data.accountMapping, function (m) { return m.accrual_type; });
        var costCenters = byKey(data.costCenters, function (m) { return m.cost_center; });
        var glAcc = byKey(data.glAccounts, function (m) { return m.gl_account; });
        // History rows match on the exact ref_key, or on TYPE:REF:* (a wildcard basis) which is how manual accruals are keyed.
        var histByRef = {}; (data.history || []).forEach(function (h) { (histByRef[h.ref_key] = histByRef[h.ref_key] || []).push(h); });
        function histFor(key) { var wild = key.split(":").slice(0, 2).join(":") + ":*"; return (histByRef[key] || []).concat(histByRef[wild] || []); }
        var placeholders = false;
        lines.forEach(function (c) {
            // currency
            var rate = findRate(data.fxRates, c.doc_ccy, cc, policy.rate_type || "M", pdate);
            if (rate === null) { exclude(c, "NO_FX_RATE", "No " + (policy.rate_type || "M") + " rate " + c.doc_ccy + " to " + cc + " on or before " + pdate); c.amount_cc = 0; c.fx_rate = null; c.unconverted_doc = round(c.amount_doc, dec(c.doc_ccy)); }
            else { c.rate_date = lastRateDate; c.amount_doc = round(c.amount_doc, dec(c.doc_ccy)); c.fx_rate = rate; c.amount_cc = round(c.amount_doc * rate, dec(cc)); }
            c.amount_doc = round(c.amount_doc, dec(c.doc_ccy));
            c.amount_global = null;
            if (gc && c.fx_rate !== null) { var gr = findRate(data.fxRates, cc, gc, policy.global_rate_type || "M", pdate); c.amount_global = gr === null ? null : round(c.amount_cc * gr, dec(gc)); if (gr === null) { c.flags.push("NO_GLOBAL_RATE"); } }
        });
        var seenId = {};
        lines.forEach(function (c) {
            if (c.status === "EXCLUDED") { return; }
            if (seenId[c.id]) { exclude(c, "DUPLICATE_IN_EXTRACT", "The same " + c.type + " item and basis was delivered twice by the extract; counted once"); return; }
            seenId[c.id] = true;
        });
        // D-04: an accrual booked by the agent earlier in this period whose item has dropped out of the open list (invoiced since) is proposed for reversal
        var haveRef = {}; lines.forEach(function (c) { haveRef[c.type + ":" + c.ref] = true; });
        var gone = {};
        (data.history || []).forEach(function (h) {
            var p = String(h.ref_key || "").split(":");
            if (p.length < 3 || p[2] === "*" || h.source === "MANUAL" || h.period !== period || h.reversal_status === "REVERSED") { return; }
            if (haveRef[p[0] + ":" + p[1]]) { return; }
            var g = gone[h.ref_key] = gone[h.ref_key] || { type: p[0], ref: p[1], key: h.ref_key, sum: 0, row: h }; g.sum += h.amount_cc;
        });
        Object.keys(gone).sort().forEach(function (k) {
            var g = gone[k]; if (minor(g.sum, dec(cc)) === 0) { return; }
            var c = baseCandidate(g.type, g.ref, "ADJUSTMENT", { gl_account: g.row.gl_account, cost_center: g.row.cost_center, vendor_id: g.row.vendor_id, material_group: g.row.material_group }, -g.sum, cc,
                { detail: "Accrued " + g.sum + " earlier in " + period + "; the item is no longer open (invoiced or closed)" });
            c.fx_rate = 1; c.amount_cc = round(-g.sum, dec(cc)); c.amount_global = null; c.prior_amount = g.sum; c.no_longer_needed = true;
            c.flags.push("ADJUSTMENT_TO_PRIOR", "NO_LONGER_NEEDED"); c.status = "REVIEW"; c.accepted = false; c.reason = "The accrual of " + g.sum + " booked for " + period + " is no longer needed: reverse it";
            lines.push(c);
        });
        // D-02: a manual accrual keyed TYPE:REF:* is shared out over the basis lines of that item once (by size), not deducted from each line
        var wild = {};
        lines.forEach(function (c) {
            if (c.status === "EXCLUDED" || c.no_longer_needed || !(c.amount_cc > 0)) { return; }
            (wild[c.type + ":" + c.ref] = wild[c.type + ":" + c.ref] || []).push(c);
        });
        var wildShare = {};
        Object.keys(wild).forEach(function (k) {
            var rows = (histByRef[k + ":*"] || []).filter(function (h) { return h.period === period && h.reversal_status !== "REVERSED"; });
            if (!rows.length) { return; }
            var total = rows.reduce(function (a, h) { return a + h.amount_cc; }, 0), need = wild[k].reduce(function (a, c) { return a + c.amount_cc; }, 0), left = total;
            wild[k].forEach(function (c, i) {
                var part = i === wild[k].length - 1 ? left : round(total * c.amount_cc / need, dec(cc)); left = round(left - part, dec(cc));
                wildShare[c.id] = { amount: part, source: rows[0].source };
            });
        });
        lines.forEach(function (c) {
            if (c.status === "EXCLUDED") { return; }
            // D-18: an exchange rate older than policy.max_rate_age_days (default 100) is not used silently: the line goes to review
            var maxAge = policy.max_rate_age_days || 100;
            if (c.rate_date && c.fx_rate !== 1 && ageDays(c.rate_date, pdate) > maxAge) {
                c.flags.push("STALE_RATE"); if (c.status === "PROPOSED") { c.status = "REVIEW"; c.accepted = false; c.reason = "The exchange rate used is dated " + c.rate_date + " (" + ageDays(c.rate_date, pdate) + " days before the posting date, limit " + maxAge + ")"; }
            }
            var prior = [];
            if (!c.no_longer_needed) {
                // duplicates and prior accruals (manual accruals are part of history)
                prior = (histByRef[c.ref_key] || []).filter(function (h) { return h.period === period && h.reversal_status !== "REVERSED"; });
                var ws = wildShare[c.id];
                if (prior.length || ws) {
                    var sum = prior.reduce(function (a, h) { return a + h.amount_cc; }, 0) + (ws ? ws.amount : 0);
                    var manual = (prior[0] ? prior[0].source : ws.source) === "MANUAL";
                    if (minor(sum, dec(cc)) === minor(c.amount_cc, dec(cc))) { exclude(c, "ALREADY_ACCRUED", "Already accrued in " + period + (manual ? " (manual posting)" : "")); return; }
                    c.prior_amount = sum; c.amount_cc = round(c.amount_cc - sum, dec(cc)); c.amount_doc = c.fx_rate ? round(c.amount_cc / c.fx_rate, dec(c.doc_ccy)) : c.amount_doc;
                    c.basis = "ADJUSTMENT"; c.flags.push("ADJUSTMENT_TO_PRIOR"); c.status = "REVIEW"; c.accepted = false; c.reason = "Adjusts an accrual of " + sum + " already booked for " + period;
                    if (c.amount_cc === 0) { exclude(c, "ALREADY_ACCRUED", "Already accrued"); return; }
                    // D-03: with a prior accrual the threshold applies to the adjustment, so an over-accrual that fell below it is still corrected
                    if (Math.abs(c.amount_cc) < (policy.line_threshold || 0)) { exclude(c, "BELOW_THRESHOLD", "The adjustment of " + c.amount_cc + " " + cc + " is below the line threshold of " + policy.line_threshold + " " + cc); return; }
                } else if (Math.abs(c.amount_cc) < (policy.line_threshold || 0)) { exclude(c, "BELOW_THRESHOLD", "Below the line threshold of " + policy.line_threshold + " " + cc); return; }
            }
            if (c.amount_cc === 0) { exclude(c, "ZERO_AMOUNT", "The amount is zero: nothing to accrue"); return; }
            var pend = histFor(c.ref_key).filter(function (h) { return h.period === prev && h.reversal_status === "PENDING"; });
            if (pend.length) { c.flags.push("PREVIOUS_REVERSAL_PENDING"); if (c.status === "PROPOSED") { c.status = "REVIEW"; c.accepted = false; c.reason = "Previous period accrual has not been reversed yet"; } }
            // accounts
            var map = amap[c.type];
            if (c.type === "GRIR") { c.gl_account = map ? map.expense_account : "PLACEHOLDER"; if (!map) { placeholders = true; c.flags.push("PLACEHOLDER_ACCOUNT"); } }
            if (!c.gl_account) { if (map && map.expense_account) { c.gl_account = map.expense_account; c.flags.push("ACCOUNT_FROM_MAPPING"); } else { c.gl_account = "PLACEHOLDER"; placeholders = true; c.flags.push("PLACEHOLDER_ACCOUNT"); } }
            if (map && map.liability_account) { c.liability_account = map.liability_account; } else { c.liability_account = "PLACEHOLDER"; placeholders = true; if (c.flags.indexOf("PLACEHOLDER_ACCOUNT") < 0) { c.flags.push("PLACEHOLDER_ACCOUNT"); } }
            if (data.glAccounts && data.glAccounts.length && c.gl_account !== "PLACEHOLDER" && !glAcc[c.gl_account]) { exclude(c, "UNKNOWN_ACCOUNT", "G/L account " + c.gl_account + " not found"); c.status = "BLOCKED"; return; }
            if (data.glAccounts && data.glAccounts.length && c.liability_account !== "PLACEHOLDER" && !glAcc[c.liability_account]) { exclude(c, "LIABILITY_ACCOUNT_UNKNOWN", "Liability account " + c.liability_account + " not found"); c.status = "BLOCKED"; return; }
            if (glAcc[c.liability_account] && glAcc[c.liability_account].blocked) { exclude(c, "LIABILITY_ACCOUNT_BLOCKED", "Liability account " + c.liability_account + " is blocked"); c.status = "BLOCKED"; return; }
            if (glAcc[c.gl_account] && glAcc[c.gl_account].blocked) { exclude(c, "ACCOUNT_BLOCKED", "G/L account " + c.gl_account + " is blocked"); c.status = "BLOCKED"; return; }
            var needCc = c.type !== "GRIR" && (policy.require_cost_center !== false) && !c.cost_center && !c.order_id && !c.wbs_element;
            if (needCc) {
                var sug = mode === "Assisted" ? suggestCostCenter(c, data.history) : null;
                if (sug) { c.cost_center = sug.cost_center; c.suggested = sug; c.flags.push("SUGGESTED_COST_CENTER"); c.status = "REVIEW"; c.accepted = false; c.reason = "Cost center suggested: " + sug.evidence; }
                else { exclude(c, "NO_COST_CENTER", "No cost center, order or WBS on the item" + (mode === "Assisted" ? " and no history to suggest one" : " (Rules mode does not suggest)")); c.status = "BLOCKED"; return; }
            }
            if (c.cost_center && costCenters[c.cost_center] && costCenters[c.cost_center].blocked) { exclude(c, "CC_BLOCKED", "Cost center " + c.cost_center + " is blocked"); c.status = "BLOCKED"; return; }
            if (c.cost_center && data.costCenters && data.costCenters.length && !costCenters[c.cost_center]) { exclude(c, "CC_UNKNOWN", "Cost center " + c.cost_center + " not found"); c.status = "BLOCKED"; return; }
            if (c.cost_center && !(data.costCenters && data.costCenters.length)) {   // D-22: no master data delivered, so the existence of the cost centre is not verified
                c.flags.push("COST_CENTER_NOT_VERIFIED"); if (c.status === "PROPOSED") { c.status = "REVIEW"; c.accepted = false; c.reason = "No cost center master data was delivered: the cost center " + c.cost_center + " is not verified"; }
            }
            if (c.status === "PROPOSED" && c.type === "GRIR") { c.flags.push("RECLASS"); }
        });
        return { lines: lines, stats: raw.stats, placeholders: placeholders, snapshot_id: snapshotId || "" };
    }

    function summarize(lines, policy) {
        var cc = policy.company_currency, d = dec(cc);
        var s = { counts: { PROPOSED: 0, REVIEW: 0, EXCLUDED: 0, BLOCKED: 0 }, accepted: 0, accepted_total_cc: 0, proposed_total_cc: 0, review_total_cc: 0, by_type: {}, escalate: false, ccy: cc };
        lines.forEach(function (l) {
            s.counts[l.status] = (s.counts[l.status] || 0) + 1;
            if (l.status === "PROPOSED") { s.proposed_total_cc += l.amount_cc; }
            if (l.status === "REVIEW") { s.review_total_cc += l.amount_cc; }
            if (l.accepted && (l.status === "PROPOSED" || l.status === "REVIEW") && l.amount_cc !== 0) { s.accepted++; s.accepted_total_cc += l.amount_cc; s.by_type[l.type] = (s.by_type[l.type] || 0) + l.amount_cc; }
        });
        s.accepted_total_cc = round(s.accepted_total_cc, d); s.proposed_total_cc = round(s.proposed_total_cc, d); s.review_total_cc = round(s.review_total_cc, d);
        var abs = lines.filter(function (l) { return l.accepted; }).reduce(function (a, l) { return a + Math.abs(l.amount_cc); }, 0);
        s.escalate = policy.escalation_threshold > 0 && abs > policy.escalation_threshold;
        return s;
    }

    // ---------- journal ----------
    function buildJournals(lines, policy, period, runKey) {
        var cc = policy.company_currency, d = dec(cc), split = policy.line_split || 900;
        var acc = lines.filter(function (l) { return l.accepted && (l.status === "PROPOSED" || l.status === "REVIEW") && l.amount_cc !== 0; });
        var ledgers = String(policy.ledgers || "0L").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
        var journals = [], placeholders = false;
        var chunks = []; for (var i = 0; i < acc.length; i += split) { chunks.push(acc.slice(i, i + split)); }
        ledgers.forEach(function (ledger) {
            chunks.forEach(function (chunk, ci) {
                var items = [], n = 1, credits = {}; var debit = 0, credit = 0; placeholders = false;
                chunk.forEach(function (l) {
                    var amt = Math.abs(l.amount_cc), neg = l.amount_cc < 0;
                    var expDc = neg ? "H" : "S", liabDc = neg ? "S" : "H";
                    items.push({ item_no: n++, dc: expDc, gl_account: l.gl_account, amount_cc: amt, currency: cc, cost_center: l.cost_center || "", order_id: l.order_id || "", wbs_element: l.wbs_element || "", profit_center: l.profit_center || "",
                        assignment: (l.type + ":" + l.ref).substring(0, 18), text: (l.type + " " + l.ref + " " + l.basis).substring(0, 50), ref_key: l.ref_key, line_id: l.id });
                    if (expDc === "S") { debit += amt; } else { credit += amt; }
                    var k = l.liability_account + "|" + liabDc; credits[k] = (credits[k] || 0) + amt;
                    if (l.flags.indexOf("PLACEHOLDER_ACCOUNT") >= 0) { placeholders = true; }
                });
                Object.keys(credits).sort().forEach(function (k) {
                    var p = k.split("|"); var amt = round(credits[k], d);
                    items.push({ item_no: n++, dc: p[1], gl_account: p[0], amount_cc: amt, currency: cc, cost_center: "", order_id: "", wbs_element: "", profit_center: "", assignment: "", text: ("Accrued liability " + period).substring(0, 50), ref_key: "", line_id: "" });
                    if (p[1] === "S") { debit += amt; } else { credit += amt; }
                });
                debit = round(debit, d); credit = round(credit, d);
                journals.push({ id: runKey + "-" + ledger + "-" + (ci + 1), ledger: ledger, part: ci + 1, parts: chunks.length,
                    header: { company_code: policy.company_code, doc_type: policy.accrual_doc_type || "SA", posting_date: postingDate(period), document_date: postingDate(period), reference: runKey + "-" + (ci + 1),
                        header_text: "Accrual " + period, currency: cc, period: period, reversal_date: reversalDate(period), reversal_reason: "Accrual reversal" },
                    items: items, totals: { debit: debit, credit: credit, balanced: minor(debit, d) === minor(credit, d) }, placeholders: placeholders });
            });
        });
        return journals;
    }


    // Pure SHA-256 (FIPS 180-4) used only when the browser offers no crypto.subtle (non-secure origin): the approval stays bound to the content.
    function sha256Hex(text) {
        var bytes = (typeof TextEncoder !== "undefined") ? Array.prototype.slice.call(new TextEncoder().encode(text)) : unescape(encodeURIComponent(text)).split("").map(function (ch) { return ch.charCodeAt(0); });
        var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
        var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
        var bitLen = bytes.length * 8; bytes.push(0x80); while (bytes.length % 64 !== 56) { bytes.push(0); }
        var hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
        [hi, lo].forEach(function (w) { bytes.push((w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255); });
        function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
        for (var off = 0; off < bytes.length; off += 64) {
            var W = new Array(64), i;
            for (i = 0; i < 16; i++) { W[i] = ((bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3]) >>> 0; }
            for (i = 16; i < 64; i++) { var s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10); W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0; }
            var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
            for (i = 0; i < 64; i++) {
                var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
                var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22), maj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + maj) >>> 0;
                h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
            }
            H = [(H[0] + a) >>> 0, (H[1] + b) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0, (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0];
        }
        return H.map(function (x) { return ("00000000" + x.toString(16)).slice(-8); }).join("");
    }
    function digestHex(text) {
        var c = (typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.subtle) ? globalThis.crypto : null;
        if (!c) { return Promise.resolve(sha256Hex(text)); }
        return c.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); });
    }
    function hashJournals(journals) { return digestHex(canonical(journals.map(function (j) { return { header: j.header, ledger: j.ledger, items: j.items }; }))); }
    function runKeyOf(cc, period, ledgers) { return digestHex(cc + "|" + period + "|" + ledgers).then(function (h) { return h.substring(0, 12); }); }

    return { RULE_VERSION: RULE_VERSION, parseAsk: parseAsk, runGates: runGates, buildLines: buildLines, summarize: summarize, buildJournals: buildJournals,
        hashJournals: hashJournals, runKeyOf: runKeyOf, postingDate: postingDate, reversalDate: reversalDate, nextPeriod: nextPeriod, prevPeriod: prevPeriod, round: round, dec: dec, findRate: findRate, canonical: canonical };
}));
