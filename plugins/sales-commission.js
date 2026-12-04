/* ==========================================================================
   PantauMoM Built-in Plugin: Komisi Sales (Tiered / Flat + Bonus MoM)
   Menghitung komisi tim sales per bulan, membandingkan MoM, & ekspor CSV slip
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});
  if (!PantauMoM.Plugins) return;

  const DEFAULT_CONFIG = {
    basis: 'revenue', // 'revenue' | 'profit'
    scheme: 'tiered', // 'tiered' | 'flat'
    flatRate: 3.0,
    tier1Limit: 5000000,
    tier1Rate: 2.0,
    tier2Limit: 12000000,
    tier2Rate: 3.5,
    tier3Rate: 5.0,
    momBonusThreshold: 15, // % pertumbuhan MoM minimum untuk dapat bonus
    momBonusRate: 1.0      // tambahan % komisi
  };

  function getBaseAmount(metrics, basis) {
    return basis === 'profit' ? Math.max(0, metrics.profit) : Math.max(0, metrics.revenue);
  }

  function resolveTier(baseAmount, cfg) {
    if (cfg.scheme === 'flat') {
      return { label: 'Flat', rate: Number(cfg.flatRate) || 0 };
    }
    if (baseAmount >= Number(cfg.tier2Limit)) {
      return { label: 'Tier 3 (Top)', rate: Number(cfg.tier3Rate) || 0 };
    }
    if (baseAmount >= Number(cfg.tier1Limit)) {
      return { label: 'Tier 2 (Mid)', rate: Number(cfg.tier2Rate) || 0 };
    }
    return { label: 'Tier 1 (Base)', rate: Number(cfg.tier1Rate) || 0 };
  }

  function computeCommissionReport(context, cfg) {
    const U = PantauMoM.Utils;
    const A = PantauMoM.Analytics;
    const map = new Map();

    for (const tx of context.currentTxs) {
      const rep = (tx.salesRep || 'Tanpa PIC').trim();
      if (!map.has(rep)) map.set(rep, { cur: [], prev: [] });
      map.get(rep).cur.push(tx);
    }

    for (const tx of context.prevTxs) {
      const rep = (tx.salesRep || 'Tanpa PIC').trim();
      if (!map.has(rep)) map.set(rep, { cur: [], prev: [] });
      map.get(rep).prev.push(tx);
    }

    const rows = [];
    let totalCurCommission = 0;
    let totalPrevCommission = 0;
    let totalCurBase = 0;
    let bonusEarners = 0;

    for (const [rep, bucket] of map.entries()) {
      const curM = A.computePeriodMetrics(bucket.cur);
      const prevM = A.computePeriodMetrics(bucket.prev);

      const curBase = getBaseAmount(curM, cfg.basis);
      const prevBase = getBaseAmount(prevM, cfg.basis);
      const baseMoM = U.calcMoM(curBase, prevBase);

      const curTier = resolveTier(curBase, cfg);
      const prevTier = resolveTier(prevBase, cfg);

      const eligibleBonus =
        prevBase > 0 &&
        baseMoM.pct !== null &&
        baseMoM.pct >= Number(cfg.momBonusThreshold) &&
        Number(cfg.momBonusRate) > 0;

      const bonusRate = eligibleBonus ? Number(cfg.momBonusRate) : 0;
      const effectiveRate = curTier.rate + bonusRate;
      const curCommission = (curBase * effectiveRate) / 100;
      const prevCommission = (prevBase * prevTier.rate) / 100;
      const commMoM = U.calcMoM(curCommission, prevCommission);

      totalCurCommission += curCommission;
      totalPrevCommission += prevCommission;
      totalCurBase += curBase;
      if (eligibleBonus) bonusEarners++;

      rows.push({
        rep,
        orders: curM.orders,
        prevOrders: prevM.orders,
        curRevenue: curM.revenue,
        prevRevenue: prevM.revenue,
        curProfit: curM.profit,
        curBase,
        prevBase,
        baseMoM,
        tierLabel: curTier.label,
        baseRate: curTier.rate,
        bonusRate,
        effectiveRate,
        curCommission,
        prevCommission,
        commMoM
      });
    }

    rows.sort((a, b) => b.curCommission - a.curCommission);

    const avgEffectiveRate = totalCurBase > 0 ? (totalCurCommission / totalCurBase) * 100 : 0;
    const totalMoM = U.calcMoM(totalCurCommission, totalPrevCommission);

    return {
      rows,
      totalCurCommission,
      totalPrevCommission,
      totalMoM,
      avgEffectiveRate,
      bonusEarners,
      topRep: rows[0] || null
    };
  }

  PantauMoM.Plugins.register({
    id: 'sales-commission',
    name: 'Komisi Sales & Bonus MoM',
    version: '1.0.0',
    author: 'PantauMoM Core',
    builtIn: true,
    description:
      'Menghitung komisi tim sales otomatis (Flat atau Tiered Progresif) berbasis Omzet/Profit, lengkap dengan Bonus Akselerator MoM dan ekspor rekap CSV.',
    defaultConfig: DEFAULT_CONFIG,

    getKpiCards(context, cfg) {
      const report = computeCommissionReport(context, cfg);
      return [
        {
          id: 'plugin_total_commission',
          label: 'Total Komisi Sales',
          value: report.totalCurCommission,
          prevValue: report.totalPrevCommission,
          format: 'currency',
          goodDirection: 'neutral',
          subtitle: `Rata-rata rate ${PantauMoM.Utils.formatPercent(report.avgEffectiveRate, 2)}`
        }
      ];
    },

    getInsights(context, cfg) {
      const U = PantauMoM.Utils;
      const report = computeCommissionReport(context, cfg);
      if (!report.topRep || report.topRep.curRevenue <= 0) return [];
      const top = report.topRep;
      const bonusNote = top.bonusRate > 0 ? ` termasuk bonus akselerator MoM +${top.bonusRate}%` : '';
      return [
        {
          type: 'info',
          title: `Top Sales: ${top.rep} (Plugin Komisi)`,
          text: `Mencetak omzet ${U.formatIDR(top.curRevenue, true)} (${top.orders} order) dengan estimasi komisi ${U.formatIDR(top.curCommission, true)} pada ${top.tierLabel}${bonusNote}.`
        }
      ];
    },

    onExport(context, cfg) {
      const report = computeCommissionReport(context, cfg);
      return {
        config: cfg,
        period: context.activeMonth,
        totalCommission: report.totalCurCommission,
        leaderboard: report.rows.map((r) => ({
          salesRep: r.rep,
          orders: r.orders,
          revenue: r.curRevenue,
          tier: r.tierLabel,
          effectiveRatePct: r.effectiveRate,
          commissionIDR: Math.round(r.curCommission)
        }))
      };
    },

    renderPanel(container, context, api) {
      const U = PantauMoM.Utils;
      const cfg = api.getConfig();
      const report = computeCommissionReport(context, cfg);
      const basisLabel = cfg.basis === 'profit' ? 'Profit' : 'Omzet';

      container.innerHTML = `
        <div class="card-header">
          <div class="card-title-group">
            <h3 class="card-title">Plugin Komisi Sales — ${U.escapeHtml(U.formatMonthLabel(context.activeMonth))}</h3>
            <p class="card-subtitle">Perhitungan otomatis per PIC Sales berdasarkan ${basisLabel}, skema ${cfg.scheme === 'tiered' ? 'Tiered Progresif' : 'Flat Rate'}, dan bonus akselerator pertumbuhan MoM.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="commExportCsvBtn">
              Ekspor Rekap Komisi CSV
            </button>
          </div>
        </div>

        <div class="pacing-strip" style="margin-bottom:18px;">
          <div class="pacing-stat">
            <div class="pacing-stat-label">Total Komisi Bulan Ini</div>
            <div class="pacing-stat-val">${U.formatIDR(report.totalCurCommission)}</div>
            <div class="pacing-stat-sub">vs ${U.formatIDR(report.totalPrevCommission, true)} bulan lalu (${report.totalMoM.pct !== null ? U.formatPercent(report.totalMoM.pct, 1, true) : 'N/A'})</div>
          </div>
          <div class="pacing-stat">
            <div class="pacing-stat-label">Rate Efektif Rata-rata</div>
            <div class="pacing-stat-val">${U.formatPercent(report.avgEffectiveRate, 2)}</div>
            <div class="pacing-stat-sub">Basis: ${basisLabel} • ${report.bonusEarners} sales raih bonus MoM</div>
          </div>
          <div class="pacing-stat">
            <div class="pacing-stat-label">Top Earner Periode Ini</div>
            <div class="pacing-stat-val" style="font-family:var(--font-sans);">${report.topRep ? U.escapeHtml(report.topRep.rep) : '—'}</div>
            <div class="pacing-stat-sub">${report.topRep ? `${U.formatIDR(report.topRep.curCommission)} (${report.topRep.tierLabel})` : 'Belum ada data'}</div>
          </div>
        </div>

        <div class="table-wrap" style="margin-bottom:18px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>PIC / Sales Rep</th>
                <th class="num">Order</th>
                <th class="num">${basisLabel} Kini</th>
                <th class="num">${basisLabel} Lalu</th>
                <th class="num">MoM %</th>
                <th>Tier & Rate</th>
                <th class="num">Komisi Kini</th>
                <th class="num">Selisih MoM</th>
              </tr>
            </thead>
            <tbody>
              ${report.rows.length === 0
                ? '<tr><td colspan="8" class="empty-state">Belum ada transaksi dengan data PIC Sales pada periode ini.</td></tr>'
                : report.rows
                    .map(
                      (r) => `
                  <tr>
                    <td><strong>${U.escapeHtml(r.rep)}</strong></td>
                    <td class="num">${U.formatNumber(r.orders)}</td>
                    <td class="num">${U.formatIDR(r.curBase)}</td>
                    <td class="num text-muted">${U.formatIDR(r.prevBase)}</td>
                    <td class="num">${U.renderDeltaPill(r.baseMoM)}</td>
                    <td>
                      <span class="tag-chip">${U.escapeHtml(r.tierLabel)} (${U.formatPercent(r.baseRate, 1)})</span>
                      ${r.bonusRate > 0 ? `<span class="delta-pill up" style="margin-left:4px;">+${r.bonusRate}% MoM</span>` : ''}
                    </td>
                    <td class="num"><strong>${U.formatIDR(r.curCommission)}</strong></td>
                    <td class="num ${r.commMoM.delta >= 0 ? 'text-pos' : 'text-neg'}">${U.formatSignedDelta(r.commMoM.delta, 'currency')}</td>
                  </tr>
                `
                    )
                    .join('')}
            </tbody>
            ${report.rows.length > 0 ? `
              <tfoot>
                <tr>
                  <td>Total Tim (${report.rows.length} PIC)</td>
                  <td class="num">${U.formatNumber(context.current.orders)}</td>
                  <td class="num">${U.formatIDR(report.rows.reduce((s, r) => s + r.curBase, 0))}</td>
                  <td class="num">${U.formatIDR(report.rows.reduce((s, r) => s + r.prevBase, 0))}</td>
                  <td class="num"></td>
                  <td>Rata-rata ${U.formatPercent(report.avgEffectiveRate, 2)}</td>
                  <td class="num">${U.formatIDR(report.totalCurCommission)}</td>
                  <td class="num">${U.formatSignedDelta(report.totalMoM.delta, 'currency')}</td>
                </tr>
              </tfoot>
            ` : ''}
          </table>
        </div>

        <form id="commConfigForm" style="background:var(--bg-surface-subtle);border:1px solid var(--border-subtle);border-radius:var(--radius-md);padding:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
            <strong style="font-size:0.86rem;">Pengaturan Aturan Komisi Sales</strong>
            <button type="submit" class="btn btn-primary btn-sm">Simpan Aturan Komisi</button>
          </div>
          <div class="form-grid" style="grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));">
            <div class="form-group">
              <label class="form-label" for="commBasis">Basis Perhitungan</label>
              <select class="select" id="commBasis" name="basis">
                <option value="revenue" ${cfg.basis === 'revenue' ? 'selected' : ''}>Omzet (Revenue)</option>
                <option value="profit" ${cfg.basis === 'profit' ? 'selected' : ''}>Profit (Laba)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="commScheme">Skema Rate</label>
              <select class="select" id="commScheme" name="scheme">
                <option value="tiered" ${cfg.scheme === 'tiered' ? 'selected' : ''}>Tiered Progresif (3 Level)</option>
                <option value="flat" ${cfg.scheme === 'flat' ? 'selected' : ''}>Flat Rate (%)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="commFlatRate">Flat Rate (%)</label>
              <input class="input mono" type="number" step="0.1" min="0" id="commFlatRate" name="flatRate" value="${cfg.flatRate}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commTier1Rate">Tier 1 (&lt; Batas 1) %</label>
              <input class="input mono" type="number" step="0.1" min="0" id="commTier1Rate" name="tier1Rate" value="${cfg.tier1Rate}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commTier1Limit">Batas Tier 2 (Rp)</label>
              <input class="input mono" type="number" step="500000" min="0" id="commTier1Limit" name="tier1Limit" value="${cfg.tier1Limit}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commTier2Rate">Tier 2 %</label>
              <input class="input mono" type="number" step="0.1" min="0" id="commTier2Rate" name="tier2Rate" value="${cfg.tier2Rate}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commTier2Limit">Batas Tier 3 (Rp)</label>
              <input class="input mono" type="number" step="500000" min="0" id="commTier2Limit" name="tier2Limit" value="${cfg.tier2Limit}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commTier3Rate">Tier 3 %</label>
              <input class="input mono" type="number" step="0.1" min="0" id="commTier3Rate" name="tier3Rate" value="${cfg.tier3Rate}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commMomThreshold">Syarat Bonus MoM (%)</label>
              <input class="input mono" type="number" step="1" min="0" id="commMomThreshold" name="momBonusThreshold" value="${cfg.momBonusThreshold}">
            </div>
            <div class="form-group">
              <label class="form-label" for="commMomRate">Bonus Akselerator (+%)</label>
              <input class="input mono" type="number" step="0.1" min="0" id="commMomRate" name="momBonusRate" value="${cfg.momBonusRate}">
            </div>
          </div>
        </form>
      `;

      const form = container.querySelector('#commConfigForm');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          api.setConfig({
            basis: fd.get('basis'),
            scheme: fd.get('scheme'),
            flatRate: U.toNumber(fd.get('flatRate'), 3),
            tier1Limit: U.toNumber(fd.get('tier1Limit'), 5000000),
            tier1Rate: U.toNumber(fd.get('tier1Rate'), 2),
            tier2Limit: U.toNumber(fd.get('tier2Limit'), 12000000),
            tier2Rate: U.toNumber(fd.get('tier2Rate'), 3.5),
            tier3Rate: U.toNumber(fd.get('tier3Rate'), 5),
            momBonusThreshold: U.toNumber(fd.get('momBonusThreshold'), 15),
            momBonusRate: U.toNumber(fd.get('momBonusRate'), 1)
          });
          api.notify('Aturan Plugin Komisi Sales berhasil disimpan.');
        });
      }

      const exportBtn = container.querySelector('#commExportCsvBtn');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          const headers = [
            'periode', 'sales_rep', 'jumlah_order', `basis_${cfg.basis}_kini`,
            `basis_${cfg.basis}_lalu`, 'mom_persen', 'tier', 'rate_dasar_pct',
            'bonus_mom_pct', 'rate_efektif_pct', 'komisi_rp'
          ];
          const csvRows = report.rows.map((r) => [
            context.activeMonth,
            r.rep,
            r.orders,
            Math.round(r.curBase),
            Math.round(r.prevBase),
            r.baseMoM.pct !== null ? r.baseMoM.pct.toFixed(2) : '',
            r.tierLabel,
            r.baseRate,
            r.bonusRate,
            r.effectiveRate,
            Math.round(r.curCommission)
          ]);
          const csv = U.toCSV(headers, csvRows);
          U.downloadFile(`pantaumom_komisi_sales_${context.activeMonth}.csv`, csv, 'text/csv;charset=utf-8;');
          api.notify(`Rekap Komisi Sales ${context.activeMonth} diekspor ke CSV.`);
        });
      }
    }
  });
})(window);
