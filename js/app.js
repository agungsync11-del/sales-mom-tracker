/* ==========================================================================
   PantauMoM — Main Application Controller
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});
  const U = PantauMoM.Utils;
  const S = PantauMoM.Storage;
  const A = PantauMoM.Analytics;
  const F = PantauMoM.FormulaEngine;
  const C = PantauMoM.Charts;
  const P = PantauMoM.Plugins;

  let state = null;

  const ui = {
    activeView: 'overview',
    trendMetric: 'revenue',
    pacingMode: 'cumulative',
    driverDim: 'product',
    breakdownDim: 'product',
    breakdownSort: { key: 'curRevenue', dir: 'desc' },
    breakdownSearch: '',
    txSearch: '',
    txMonthFilter: 'active',
    txCategoryFilter: '',
    txChannelFilter: ''
  };

  const VIEW_META = {
    overview: {
      title: 'Ringkasan Performa MoM',
      subtitle: 'KPI inti, tren bulanan + MoM %, pacing harian tgl 1–31, variance driver, dan insight otomatis'
    },
    breakdown: {
      title: 'Breakdown Multi-Dimensi MoM',
      subtitle: 'Perbandingan performa per produk, kategori, channel, mingguan (1–5), PIC sales, dan custom field'
    },
    transactions: {
      title: 'Data Transaksi Penjualan',
      subtitle: 'Catat, ubah, cari, dan ekspor seluruh transaksi offline langsung di browser'
    },
    studio: {
      title: 'Feature Studio',
      subtitle: 'Buat Custom Fields transaksi dan Rumus KPI Kustom tanpa kode dengan live preview MoM'
    },
    plugins: {
      title: 'Arsitektur Plugin & Komisi Sales',
      subtitle: 'Kelola ekstensi modular PantauPluginAPI dan jalankan kalkulasi Komisi Sales MoM'
    }
  };

  /* ========================================================================
     Initialization
     ======================================================================== */
  function init() {
    state = S.loadState();

    // Initialize Plugin Host & load persisted custom plugins
    P.initHost({
      getState: () => state,
      saveState: () => S.saveState(state),
      notify: showToast,
      requestRender: () => renderAll()
    });
    P.loadPersistedCustomPlugins();

    applyTheme(state.settings.theme || 'light');
    ensureValidActiveMonth();
    bindGlobalEvents();
    renderFormulaPresets();
    renderAll();
    registerServiceWorker();
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function ensureValidActiveMonth() {
    const months = A.getAvailableMonths(state.transactions);
    if (!state.settings.activeMonth || !months.includes(state.settings.activeMonth)) {
      state.settings.activeMonth = months[0];
    }
    if (!state.settings.compareMonth) {
      state.settings.compareMonth = 'auto';
    }
  }

  function saveAndRender() {
    S.saveState(state);
    renderAll();
  }

  function showToast(message, type = 'info') {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 200ms ease';
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    state.settings.theme = t;
    const label = document.getElementById('themeToggleText');
    if (label) label.textContent = t === 'dark' ? 'Mode Terang' : 'Mode Gelap';
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  /* ========================================================================
     Master Render Orchestrator
     ======================================================================== */
  function getCurrentContext() {
    ensureValidActiveMonth();
    return A.getComparisonData(
      state.transactions,
      state.settings.activeMonth,
      state.settings.compareMonth,
      Boolean(state.settings.appleToApple)
    );
  }

  function renderAll() {
    const ctx = getCurrentContext();
    renderNavigationBadges();
    renderPeriodSelectors(ctx);
    renderOverview(ctx);
    renderBreakdownView(ctx);
    renderTransactionsView(ctx);
    renderFeatureStudio(ctx);
    renderPluginsView(ctx);
    refreshFormDatalists();
  }

  function renderNavigationBadges() {
    const txBadge = document.getElementById('navTxCount');
    const studioBadge = document.getElementById('navStudioCount');
    const pluginBadge = document.getElementById('navPluginCount');
    const storageLbl = document.getElementById('storageSizeLabel');

    if (txBadge) txBadge.textContent = state.transactions.length;
    if (studioBadge) {
      const activeFields = state.customFields.filter((f) => f.enabled).length;
      const activeKpis = state.customKpis.filter((k) => k.enabled).length;
      studioBadge.textContent = activeFields + activeKpis;
    }
    if (pluginBadge) pluginBadge.textContent = P.getActivePlugins().length;
    if (storageLbl) storageLbl.textContent = `${S.getStorageUsageKB()} KB`;
  }

  function renderPeriodSelectors(ctx) {
    const months = A.getAvailableMonths(state.transactions);
    const activeSel = document.getElementById('activeMonthSelect');
    const compareSel = document.getElementById('compareMonthSelect');
    const mtdInput = document.getElementById('mtdToggleInput');
    const mtdLabel = document.getElementById('mtdToggleLabel');
    const mtdText = document.getElementById('mtdToggleText');

    if (activeSel) {
      activeSel.innerHTML = months
        .map((m) => `<option value="${m}" ${m === ctx.activeMonth ? 'selected' : ''}>${U.escapeHtml(U.formatMonthLabel(m, true))}</option>`)
        .join('');
    }

    if (compareSel) {
      const autoPrev = U.getPrevMonthKey(ctx.activeMonth);
      const opts = [
        `<option value="auto" ${state.settings.compareMonth === 'auto' ? 'selected' : ''}>${U.escapeHtml(U.formatMonthLabel(autoPrev, true))} (Auto)</option>`
      ];
      for (const m of months) {
        if (m === ctx.activeMonth) continue;
        opts.push(`<option value="${m}" ${state.settings.compareMonth === m ? 'selected' : ''}>${U.escapeHtml(U.formatMonthLabel(m, true))}</option>`);
      }
      compareSel.innerHTML = opts.join('');
    }

    if (mtdInput && mtdLabel && mtdText) {
      mtdInput.checked = Boolean(state.settings.appleToApple);
      mtdLabel.classList.toggle('active', Boolean(state.settings.appleToApple));
      mtdText.textContent = state.settings.appleToApple
        ? `Setara Tgl 1–${ctx.cutoffDay}`
        : 'Setara MTD';
    }
  }

  /* ========================================================================
     VIEW 1: Overview MoM
     ======================================================================== */
  function renderOverview(ctx) {
    renderCoreKpis(ctx);
    renderExtendedKpis(ctx);

    const pacing = A.getDailyPacing(ctx.currentAll, ctx.prevAll, ctx.activeMonth, ctx.prevMonth);
    const driversByDim = {
      product: A.getVarianceDrivers(ctx, 'product'),
      category: A.getVarianceDrivers(ctx, 'category'),
      channel: A.getVarianceDrivers(ctx, 'channel')
    };

    const pluginInsights = P.collectInsights(ctx);
    const insights = A.generateAutoInsights(ctx, pacing, driversByDim, pluginInsights);
    renderAutoInsights(insights);

    const trendSeries = A.getMonthlyTrend(state.transactions, 12);
    C.renderMonthlyTrendChart(
      document.getElementById('monthlyTrendChart'),
      trendSeries,
      ui.trendMetric,
      ctx.activeMonth,
      (monthKey) => {
        state.settings.activeMonth = monthKey;
        state.settings.compareMonth = 'auto';
        saveAndRender();
        showToast(`Periode dialihkan ke ${U.formatMonthLabel(monthKey)}.`);
      }
    );

    renderDailyPacingSection(ctx, pacing);
    renderVarianceDriversSection(driversByDim[ui.driverDim] || driversByDim.product);
  }

  function renderCoreKpis(ctx) {
    const grid = document.getElementById('coreKpiGrid');
    if (!grid) return;

    const prevLbl = U.formatMonthLabel(ctx.prevMonth, true);
    const cards = [
      {
        label: 'Omzet (Revenue)',
        value: U.formatIDR(ctx.current.revenue, ctx.current.revenue >= 1e8),
        fullTitle: U.formatIDR(ctx.current.revenue),
        prev: U.formatIDR(ctx.previous.revenue, true),
        deltaText: U.formatSignedDelta(ctx.mom.revenue.delta, 'currency'),
        pill: U.renderDeltaPill(ctx.mom.revenue)
      },
      {
        label: 'Profit (Laba)',
        value: U.formatIDR(ctx.current.profit, Math.abs(ctx.current.profit) >= 1e8),
        fullTitle: U.formatIDR(ctx.current.profit),
        prev: U.formatIDR(ctx.previous.profit, true),
        deltaText: U.formatSignedDelta(ctx.mom.profit.delta, 'currency'),
        pill: U.renderDeltaPill(ctx.mom.profit)
      },
      {
        label: 'Margin Laba',
        value: U.formatPercent(ctx.current.margin, 1),
        fullTitle: U.formatPercent(ctx.current.margin, 2),
        prev: U.formatPercent(ctx.previous.margin, 1),
        deltaText: U.formatPP(ctx.mom.margin.delta, 1),
        pill: U.renderDeltaPill(ctx.mom.margin, { isPP: true })
      },
      {
        label: 'Jumlah Order',
        value: U.formatNumber(ctx.current.orders),
        fullTitle: `${ctx.current.orders} transaksi (${ctx.current.qty} unit)`,
        prev: `${U.formatNumber(ctx.previous.orders)} order`,
        deltaText: `${U.formatSignedDelta(ctx.mom.orders.delta, 'number')} order`,
        pill: U.renderDeltaPill(ctx.mom.orders)
      },
      {
        label: 'AOV (Rata-rata Order)',
        value: U.formatIDR(ctx.current.aov),
        fullTitle: U.formatIDR(ctx.current.aov),
        prev: U.formatIDR(ctx.previous.aov, true),
        deltaText: U.formatSignedDelta(ctx.mom.aov.delta, 'currency'),
        pill: U.renderDeltaPill(ctx.mom.aov)
      }
    ];

    grid.innerHTML = cards
      .map(
        (c) => `
        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">${U.escapeHtml(c.label)}</span>
            ${c.pill}
          </div>
          <div class="kpi-value" title="${U.escapeHtml(c.fullTitle)}">${U.escapeHtml(c.value)}</div>
          <div class="kpi-footer">
            <div class="kpi-compare">
              <span>${U.escapeHtml(prevLbl)}: <strong>${U.escapeHtml(c.prev)}</strong></span>
            </div>
            <span class="mono" style="font-size:0.74rem;color:var(--text-secondary);font-weight:600;">${U.escapeHtml(c.deltaText)}</span>
          </div>
        </article>
      `
      )
      .join('');
  }

  function renderExtendedKpis(ctx) {
    const wrapper = document.getElementById('extendedKpiWrapper');
    const grid = document.getElementById('extendedKpiGrid');
    if (!wrapper || !grid) return;

    const cards = [];
    const prevLbl = U.formatMonthLabel(ctx.prevMonth, true);

    // 1. Custom KPIs from Feature Studio
    for (const kpi of state.customKpis.filter((k) => k.enabled)) {
      const curEval = F.evaluate(kpi.formula, { metrics: ctx.current, transactions: ctx.currentTxs });
      const prevEval = F.evaluate(kpi.formula, { metrics: ctx.previous, transactions: ctx.prevTxs });
      if (!curEval.ok) continue;

      const curVal = curEval.value;
      const prevVal = prevEval.ok ? prevEval.value : 0;
      const mom = U.calcMoM(curVal, prevVal);
      const isPercent = kpi.format === 'percent';

      cards.push({
        label: kpi.name,
        source: 'Studio',
        valueStr: U.formatByType(curVal, kpi.format),
        prevStr: U.formatByType(prevVal, kpi.format),
        deltaStr: U.formatSignedDelta(mom.delta, kpi.format),
        pill: U.renderDeltaPill(mom, { isPP: isPercent, invertGood: kpi.goodDirection === 'lower' }),
        subtitle: kpi.description || kpi.formula
      });
    }

    // 2. Plugin KPIs
    const pluginKpis = P.collectKpiCards(ctx);
    for (const pk of pluginKpis) {
      const mom = U.calcMoM(pk.value, pk.prevValue || 0);
      cards.push({
        label: pk.label,
        source: 'Plugin',
        valueStr: U.formatByType(pk.value, pk.format || 'number'),
        prevStr: U.formatByType(pk.prevValue || 0, pk.format || 'number'),
        deltaStr: U.formatSignedDelta(mom.delta, pk.format || 'number'),
        pill: U.renderDeltaPill(mom, { isPP: Boolean(pk.isPP), invertGood: pk.goodDirection === 'lower' }),
        subtitle: pk.subtitle || pk.pluginName
      });
    }

    if (cards.length === 0) {
      wrapper.style.display = 'none';
      return;
    }

    wrapper.style.display = 'block';
    grid.innerHTML = cards
      .map(
        (c) => `
        <article class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">
              ${U.escapeHtml(c.label)}
              <span class="kpi-source-tag">${U.escapeHtml(c.source)}</span>
            </span>
            ${c.pill}
          </div>
          <div class="kpi-value">${U.escapeHtml(c.valueStr)}</div>
          <div class="kpi-footer">
            <div class="kpi-compare">
              <span>${U.escapeHtml(prevLbl)}: <strong>${U.escapeHtml(c.prevStr)}</strong></span>
            </div>
            <span class="mono" style="font-size:0.74rem;color:var(--text-secondary);font-weight:600;">${U.escapeHtml(c.deltaStr)}</span>
          </div>
        </article>
      `
      )
      .join('');
  }

  function renderAutoInsights(insights) {
    const container = document.getElementById('autoInsightsGrid');
    if (!container) return;

    const icons = {
      positive: '↗',
      negative: '↘',
      warning: '!',
      info: '✦'
    };

    container.innerHTML = insights
      .map(
        (ins) => `
        <div class="insight-card ${U.escapeHtml(ins.type || 'info')}">
          <div class="insight-icon" aria-hidden="true">${icons[ins.type] || '✦'}</div>
          <div class="insight-body">
            <div class="insight-title">${U.escapeHtml(ins.title)}</div>
            <div class="insight-text">${U.escapeHtml(ins.text)}</div>
          </div>
        </div>
      `
      )
      .join('');
  }

  function renderDailyPacingSection(ctx, pacing) {
    const strip = document.getElementById('pacingSummaryStrip');
    const legCur = document.getElementById('pacingLegCur');
    const legPrev = document.getElementById('pacingLegPrev');
    const legProjWrap = document.getElementById('pacingLegProjWrap');

    const activeLbl = U.formatMonthLabel(ctx.activeMonth, true);
    const prevLbl = U.formatMonthLabel(ctx.prevMonth, true);

    if (legCur) legCur.textContent = activeLbl;
    if (legPrev) legPrev.textContent = prevLbl;
    if (legProjWrap) {
      legProjWrap.style.display = ui.pacingMode === 'cumulative' && pacing.isPartialMonth ? 'inline-flex' : 'none';
    }

    if (strip) {
      const pacingPct = pacing.pacingMoM.pct !== null ? U.formatPercent(pacing.pacingMoM.pct, 1, true) : 'Baru';
      const projPct = pacing.projectedVsPrevMoM.pct !== null ? U.formatPercent(pacing.projectedVsPrevMoM.pct, 1, true) : 'N/A';

      strip.innerHTML = `
        <div class="pacing-stat">
          <div class="pacing-stat-label">Pacing s/d Tgl ${pacing.elapsedDay}</div>
          <div class="pacing-stat-val">${U.formatIDR(pacing.curAtCutoff, true)}</div>
          <div class="pacing-stat-sub">vs ${U.formatIDR(pacing.prevAtCutoff, true)} (${pacingPct})</div>
        </div>
        <div class="pacing-stat">
          <div class="pacing-stat-label">Rata-rata Harian</div>
          <div class="pacing-stat-val">${U.formatIDR(pacing.avgDaily, true)}/hr</div>
          <div class="pacing-stat-sub">Puncak Tgl ${pacing.peakDay.day}: ${U.formatIDR(pacing.peakDay.revenue, true)}</div>
        </div>
        <div class="pacing-stat">
          <div class="pacing-stat-label">${pacing.isPartialMonth ? 'Proyeksi Akhir Bulan' : 'Total Akhir Bulan'}</div>
          <div class="pacing-stat-val">${U.formatIDR(pacing.isPartialMonth ? pacing.projectedEOM : pacing.curAtCutoff, true)}</div>
          <div class="pacing-stat-sub">${pacing.isPartialMonth ? `Run-rate ${projPct} vs ${prevLbl}` : `Penuh ${pacing.daysInActive} hari`}</div>
        </div>
      `;
    }

    C.renderDailyPacingChart(
      document.getElementById('dailyPacingChart'),
      pacing,
      ui.pacingMode,
      activeLbl,
      prevLbl
    );
  }

  function renderVarianceDriversSection(drivers) {
    const pvmBox = document.getElementById('pvmBridgeBox');
    if (pvmBox) {
      const cls = (v) => (v > 0 ? 'text-pos' : v < 0 ? 'text-neg' : 'text-muted');
      pvmBox.innerHTML = `
        <div class="pvm-box">
          <div class="pvm-box-label">Total Selisih MoM</div>
          <div class="pvm-box-value ${cls(drivers.totalDelta)}">${U.formatSignedDelta(drivers.totalDelta, 'currency')}</div>
          <div class="pvm-box-desc">Volume + Efek AOV</div>
        </div>
        <div class="pvm-box">
          <div class="pvm-box-label">Efek Volume Order</div>
          <div class="pvm-box-value ${cls(drivers.volumeImpact)}">${U.formatSignedDelta(drivers.volumeImpact, 'currency')}</div>
          <div class="pvm-box-desc">Δ Order × AOV Lalu</div>
        </div>
        <div class="pvm-box">
          <div class="pvm-box-label">Efek Nilai / AOV</div>
          <div class="pvm-box-value ${cls(drivers.aovImpact)}">${U.formatSignedDelta(drivers.aovImpact, 'currency')}</div>
          <div class="pvm-box-desc">Δ AOV × Order Kini</div>
        </div>
      `;
    }

    C.renderVarianceDriverList(document.getElementById('varianceDriverChart'), drivers);
  }

  /* ========================================================================
     VIEW 2: Multi-Dimensional Breakdown
     ======================================================================== */
  function renderBreakdownView(ctx) {
    const cfSelect = document.getElementById('breakdownCustomFieldSelect');
    const breakdownableCFs = state.customFields.filter(
      (f) => f.enabled && (f.type === 'select' || f.type === 'text' || f.type === 'checkbox')
    );

    if (cfSelect) {
      if (breakdownableCFs.length > 0) {
        cfSelect.style.display = 'inline-block';
        const isCfSelected = ui.breakdownDim.startsWith('cf:');
        cfSelect.innerHTML =
          `<option value="">+ Dimensi Custom Field...</option>` +
          breakdownableCFs
            .map(
              (f) => `<option value="cf:${U.escapeHtml(f.key)}" ${ui.breakdownDim === `cf:${f.key}` ? 'selected' : ''}>CF: ${U.escapeHtml(f.label)}</option>`
            )
            .join('');
        if (!isCfSelected) cfSelect.value = '';
      } else {
        cfSelect.style.display = 'none';
      }
    }

    const subtitle = document.getElementById('breakdownSubtitle');
    if (subtitle) {
      subtitle.textContent = `Perbandingan ${U.formatMonthLabel(ctx.activeMonth)} vs ${U.formatMonthLabel(ctx.prevMonth)}${ctx.appleToApple ? ` (Setara Tgl 1–${ctx.cutoffDay})` : ''}. Klik judul kolom untuk mengurutkan.`;
    }

    let rows = A.getDimensionBreakdown(ctx.currentTxs, ctx.prevTxs, ui.breakdownDim);

    if (ui.breakdownSearch.trim()) {
      const q = ui.breakdownSearch.toLowerCase().trim();
      rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    }

    // Sort
    if (ui.breakdownDim !== 'weekly' || ui.breakdownSort.key !== 'curRevenue') {
      const { key, dir } = ui.breakdownSort;
      const mult = dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        if (key === 'name') return a.name.localeCompare(b.name) * mult;
        const av = a[key] === null ? -Infinity : a[key];
        const bv = b[key] === null ? -Infinity : b[key];
        return (av - bv) * mult;
      });
    }

    const tbody = document.getElementById('breakdownTableBody');
    const tfoot = document.getElementById('breakdownTableFoot');
    if (!tbody || !tfoot) return;

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Tidak ada data untuk dimensi &amp; filter ini.</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = rows
      .map((r) => {
        const momObj = { delta: r.deltaRevenue, pct: r.momPct, status: r.momStatus };
        const deltaCls = r.deltaRevenue > 0 ? 'text-pos' : r.deltaRevenue < 0 ? 'text-neg' : 'text-muted';
        return `
          <tr>
            <td><strong>${U.escapeHtml(r.name)}</strong></td>
            <td class="num">${U.formatIDR(r.curRevenue)}</td>
            <td class="num text-muted">${U.formatIDR(r.prevRevenue)}</td>
            <td class="num ${deltaCls}">${U.formatSignedDelta(r.deltaRevenue, 'currency')}</td>
            <td class="num">${U.renderDeltaPill(momObj)}</td>
            <td class="num">${U.formatIDR(r.curProfit)}</td>
            <td class="num">${U.formatPercent(r.margin, 1)}</td>
            <td class="num">${U.formatNumber(r.orders)}</td>
            <td class="num">${U.formatIDR(r.aov)}</td>
            <td class="num">
              <div class="share-bar-cell">
                <span>${U.formatPercent(r.share, 1)}</span>
                <span class="share-bar-mini"><span style="width:${Math.min(100, Math.max(2, r.share)).toFixed(1)}%;"></span></span>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    const sumCur = rows.reduce((s, r) => s + r.curRevenue, 0);
    const sumPrev = rows.reduce((s, r) => s + r.prevRevenue, 0);
    const sumProfit = rows.reduce((s, r) => s + r.curProfit, 0);
    const sumOrders = rows.reduce((s, r) => s + r.orders, 0);
    const totMoM = U.calcMoM(sumCur, sumPrev);
    const totMargin = sumCur > 0 ? (sumProfit / sumCur) * 100 : 0;
    const totAov = sumOrders > 0 ? sumCur / sumOrders : 0;

    tfoot.innerHTML = `
      <tr>
        <td>Total (${rows.length} baris)</td>
        <td class="num">${U.formatIDR(sumCur)}</td>
        <td class="num">${U.formatIDR(sumPrev)}</td>
        <td class="num">${U.formatSignedDelta(totMoM.delta, 'currency')}</td>
        <td class="num">${U.renderDeltaPill(totMoM)}</td>
        <td class="num">${U.formatIDR(sumProfit)}</td>
        <td class="num">${U.formatPercent(totMargin, 1)}</td>
        <td class="num">${U.formatNumber(sumOrders)}</td>
        <td class="num">${U.formatIDR(totAov)}</td>
        <td class="num">100,0%</td>
      </tr>
    `;
  }

  /* ========================================================================
     VIEW 3: Transactions CRUD
     ======================================================================== */
  function renderTransactionsView(ctx) {
    const catSel = document.getElementById('txCategoryFilter');
    const chSel = document.getElementById('txChannelFilter');

    const cats = Array.from(new Set(state.transactions.map((t) => t.category).filter(Boolean))).sort();
    const chs = Array.from(new Set(state.transactions.map((t) => t.channel).filter(Boolean))).sort();

    if (catSel) {
      catSel.innerHTML =
        `<option value="">Semua Kategori</option>` +
        cats.map((c) => `<option value="${U.escapeHtml(c)}" ${ui.txCategoryFilter === c ? 'selected' : ''}>${U.escapeHtml(c)}</option>`).join('');
    }
    if (chSel) {
      chSel.innerHTML =
        `<option value="">Semua Channel</option>` +
        chs.map((c) => `<option value="${U.escapeHtml(c)}" ${ui.txChannelFilter === c ? 'selected' : ''}>${U.escapeHtml(c)}</option>`).join('');
    }

    let list = state.transactions.slice();
    if (ui.txMonthFilter === 'active') {
      list = list.filter((t) => U.getMonthKey(t.date) === ctx.activeMonth);
    }
    if (ui.txCategoryFilter) {
      list = list.filter((t) => t.category === ui.txCategoryFilter);
    }
    if (ui.txChannelFilter) {
      list = list.filter((t) => t.channel === ui.txChannelFilter);
    }
    if (ui.txSearch.trim()) {
      const q = ui.txSearch.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.product.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.channel.toLowerCase().includes(q) ||
          t.salesRep.toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => b.date.localeCompare(a.date));

    const summaryBar = document.getElementById('txSummaryBar');
    const totalRev = list.reduce((s, t) => s + (Number(t.revenue) || 0), 0);
    if (summaryBar) {
      summaryBar.textContent = `${U.formatNumber(list.length)} transaksi • Total ${U.formatIDR(totalRev)}`;
    }

    const activeCFs = state.customFields.filter((f) => f.enabled);
    const tbody = document.getElementById('txTableBody');
    if (!tbody) return;

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state"><strong>Belum ada transaksi sesuai filter</strong>Klik tombol "+ Catat Penjualan" atau impor file CSV.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .slice(0, 250)
      .map((t) => {
        const profit = t.revenue - t.cost;
        const margin = t.revenue > 0 ? (profit / t.revenue) * 100 : 0;
        const cfBadges = activeCFs
          .map((f) => {
            const val = t.customFields ? t.customFields[f.key] : '';
            if (val === '' || val === undefined || val === null) return '';
            const formatted = f.type === 'currency'
              ? U.formatIDR(Number(val) || 0, true)
              : f.type === 'checkbox'
                ? val ? 'Ya' : 'Tidak'
                : String(val);
            return `<span class="tag-chip" style="margin:1px 3px 1px 0;">${U.escapeHtml(f.label)}: ${U.escapeHtml(formatted)}</span>`;
          })
          .filter(Boolean)
          .join('');

        return `
          <tr>
            <td class="mono" style="white-space:nowrap;">${U.escapeHtml(U.formatDateID(t.date))}</td>
            <td>
              <strong>${U.escapeHtml(t.product)}</strong>
              <div style="font-size:0.74rem;color:var(--text-muted);">${U.escapeHtml(t.category)}${t.notes ? ` • ${U.escapeHtml(t.notes)}` : ''}</div>
            </td>
            <td><span class="tag-chip">${U.escapeHtml(t.channel)}</span></td>
            <td>${U.escapeHtml(t.salesRep)}</td>
            <td class="num">${U.formatNumber(t.qty)}</td>
            <td class="num"><strong>${U.formatIDR(t.revenue)}</strong></td>
            <td class="num ${profit >= 0 ? 'text-pos' : 'text-neg'}">${U.formatIDR(profit)}</td>
            <td class="num">${U.formatPercent(margin, 1)}</td>
            <td>${cfBadges || '<span class="text-muted">—</span>'}</td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-edit-tx="${U.escapeHtml(t.id)}" title="Edit">Edit</button>
                <button type="button" class="btn btn-ghost btn-sm text-neg" data-delete-tx="${U.escapeHtml(t.id)}" title="Hapus">✕</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  /* ========================================================================
     VIEW 4: Feature Studio (Custom Fields & Custom KPI Formulas)
     ======================================================================== */
  function renderFormulaPresets() {
    const sel = document.getElementById('formulaPresetSelect');
    if (!sel) return;
    sel.innerHTML =
      `<option value="">⚡ Pakai Template Rumus...</option>` +
      F.FORMULA_PRESETS.map((p, idx) => `<option value="${idx}">${U.escapeHtml(p.name)} — ${U.escapeHtml(p.formula)}</option>`).join('');
  }

  function renderFeatureStudio(ctx) {
    // 1. Custom Fields List
    const cfListEl = document.getElementById('customFieldsList');
    if (cfListEl) {
      if (state.customFields.length === 0) {
        cfListEl.innerHTML = '<div class="empty-state">Belum ada Custom Field. Tambahkan field bisnis Anda di form atas.</div>';
      } else {
        const typeLabels = {
          currency: 'Rupiah',
          number: 'Numerik',
          text: 'Teks',
          select: 'Dropdown',
          checkbox: 'Checkbox'
        };
        cfListEl.innerHTML = state.customFields
          .map(
            (f) => `
            <div class="studio-item">
              <div class="studio-item-info">
                <div class="studio-item-title">
                  <span>${U.escapeHtml(f.label)}</span>
                  <span class="tag-chip">${U.escapeHtml(typeLabels[f.type] || f.type)}</span>
                </div>
                <div class="studio-item-meta">
                  Key: <code class="mono">${U.escapeHtml(f.key)}</code>
                  ${f.type === 'number' || f.type === 'currency' ? ` • Pakai di KPI: <code class="mono">sum(${U.escapeHtml(f.key)})</code>` : ''}
                  ${f.type === 'select' && f.options.length ? ` • Opsi: ${U.escapeHtml(f.options.join(', '))}` : ''}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                <label class="switch" title="Aktifkan/Nonaktifkan field">
                  <input type="checkbox" data-toggle-cf="${U.escapeHtml(f.id)}" ${f.enabled ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </label>
                <button type="button" class="btn btn-ghost btn-sm text-neg" data-delete-cf="${U.escapeHtml(f.id)}" title="Hapus Field">Hapus</button>
              </div>
            </div>
          `
          )
          .join('');
      }
    }

    // 2. Formula Variable Chips (Built-in + Numeric Custom Fields)
    const tokenBar = document.getElementById('formulaTokensBar');
    if (tokenBar) {
      const chips = F.BUILTIN_VARIABLES.map((v) => ({ token: v.key, title: v.label }));
      for (const cf of state.customFields) {
        if (cf.enabled && (cf.type === 'number' || cf.type === 'currency')) {
          chips.push({ token: `sum(${cf.key})`, title: `Total ${cf.label}` });
          chips.push({ token: `avg(${cf.key})`, title: `Rata-rata ${cf.label}` });
        }
      }
      tokenBar.innerHTML = chips
        .map(
          (c) => `<button type="button" class="token-chip" data-insert-token="${U.escapeHtml(c.token)}" title="${U.escapeHtml(c.title)}">${U.escapeHtml(c.token)}</button>`
        )
        .join('');
    }

    // 3. Live Preview for current formula input
    updateFormulaLivePreview(ctx);

    // 4. Custom KPIs List
    const ckListEl = document.getElementById('customKpisList');
    if (ckListEl) {
      if (state.customKpis.length === 0) {
        ckListEl.innerHTML = '<div class="empty-state">Belum ada KPI Kustom. Buat metrik rumus Anda sendiri di form atas.</div>';
      } else {
        ckListEl.innerHTML = state.customKpis
          .map((k) => {
            const curEv = F.evaluate(k.formula, { metrics: ctx.current, transactions: ctx.currentTxs });
            const prevEv = F.evaluate(k.formula, { metrics: ctx.previous, transactions: ctx.prevTxs });
            const curDisp = curEv.ok ? U.formatByType(curEv.value, k.format) : `Error: ${curEv.error}`;
            const mom = curEv.ok && prevEv.ok ? U.calcMoM(curEv.value, prevEv.value) : null;

            return `
              <div class="studio-item">
                <div class="studio-item-info">
                  <div class="studio-item-title">
                    <span>${U.escapeHtml(k.name)}</span>
                    <span class="mono" style="font-size:0.82rem;color:var(--accent-primary);">${U.escapeHtml(curDisp)}</span>
                    ${mom ? U.renderDeltaPill(mom, { isPP: k.format === 'percent', invertGood: k.goodDirection === 'lower' }) : ''}
                  </div>
                  <code class="studio-item-code">${U.escapeHtml(k.formula)}</code>
                  ${k.description ? `<div class="studio-item-meta">${U.escapeHtml(k.description)}</div>` : ''}
                </div>
                <div style="display:flex;align-items:center;gap:10px;">
                  <label class="switch" title="Tampilkan di Dashboard">
                    <input type="checkbox" data-toggle-ck="${U.escapeHtml(k.id)}" ${k.enabled ? 'checked' : ''} />
                    <span class="switch-slider"></span>
                  </label>
                  <button type="button" class="btn btn-ghost btn-sm text-neg" data-delete-ck="${U.escapeHtml(k.id)}" title="Hapus KPI">Hapus</button>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  function updateFormulaLivePreview(ctx) {
    const previewEl = document.getElementById('formulaLivePreview');
    const formulaInput = document.getElementById('ckFormula');
    const formatSel = document.getElementById('ckFormat');
    if (!previewEl || !formulaInput) return;

    const expr = formulaInput.value.trim();
    if (!expr) {
      previewEl.innerHTML = '<span class="text-muted">Ketik rumus di atas atau pilih template untuk uji hitung real-time.</span>';
      return;
    }

    const fmt = formatSel ? formatSel.value : 'number';
    const curEv = F.evaluate(expr, { metrics: ctx.current, transactions: ctx.currentTxs });
    if (!curEv.ok) {
      previewEl.innerHTML = `<span class="text-neg"><strong>Sintaks Error:</strong> ${U.escapeHtml(curEv.error)}</span>`;
      return;
    }

    const prevEv = F.evaluate(expr, { metrics: ctx.previous, transactions: ctx.prevTxs });
    const mom = U.calcMoM(curEv.value, prevEv.ok ? prevEv.value : 0);

    previewEl.innerHTML = `
      <div>
        <span class="text-muted">Hasil ${U.escapeHtml(U.formatMonthLabel(ctx.activeMonth, true))}:</span>
        <strong class="mono" style="margin-left:6px;font-size:0.94rem;">${U.escapeHtml(U.formatByType(curEv.value, fmt))}</strong>
        <span class="text-muted" style="margin-left:10px;">vs ${U.escapeHtml(U.formatMonthLabel(ctx.prevMonth, true))}: ${U.escapeHtml(U.formatByType(prevEv.ok ? prevEv.value : 0, fmt))}</span>
      </div>
      ${U.renderDeltaPill(mom, { isPP: fmt === 'percent' })}
    `;
  }

  /* ========================================================================
     VIEW 5: Plugin Architecture & Active Panels
     ======================================================================== */
  function renderPluginsView(ctx) {
    const grid = document.getElementById('pluginsRegistryGrid');
    const mount = document.getElementById('pluginPanelsMount');
    const sdkEl = document.getElementById('pluginSdkCode');

    if (sdkEl && !sdkEl.textContent) {
      sdkEl.textContent = P.SDK_EXAMPLE;
    }

    if (grid) {
      const plugins = P.listAll();
      grid.innerHTML = plugins
        .map((pl) => {
          const enabled = P.isEnabled(pl.id);
          return `
            <div class="plugin-card">
              <div class="plugin-card-head">
                <div>
                  <div class="studio-item-title">
                    <span>${U.escapeHtml(pl.name)}</span>
                    <span class="tag-chip">v${U.escapeHtml(pl.version)}</span>
                    ${pl.builtIn ? '<span class="tag-chip">Bawaan</span>' : '<span class="tag-chip">Kustom</span>'}
                  </div>
                  <div class="studio-item-meta">ID: <code class="mono">${U.escapeHtml(pl.id)}</code> • Oleh ${U.escapeHtml(pl.author)}</div>
                </div>
                <label class="switch" title="Aktifkan / Nonaktifkan Plugin">
                  <input type="checkbox" data-toggle-plugin="${U.escapeHtml(pl.id)}" ${enabled ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </label>
              </div>
              <p style="margin:0;font-size:0.8rem;color:var(--text-secondary);line-height:1.45;">${U.escapeHtml(pl.description)}</p>
              ${!pl.builtIn ? `<div style="display:flex;justify-content:flex-end;"><button type="button" class="btn btn-ghost btn-sm text-neg" data-remove-custom-plugin="${U.escapeHtml(pl.id)}">Copot Plugin</button></div>` : ''}
            </div>
          `;
        })
        .join('');
    }

    P.renderActivePanels(mount, ctx);
  }

  /* ========================================================================
     Transaction Add / Edit Modal Helpers
     ======================================================================== */
  function refreshFormDatalists() {
    const fill = (id, values) => {
      const dl = document.getElementById(id);
      if (!dl) return;
      dl.innerHTML = Array.from(new Set(values.filter(Boolean)))
        .sort()
        .map((v) => `<option value="${U.escapeHtml(v)}"></option>`)
        .join('');
    };
    fill('productSuggestions', state.transactions.map((t) => t.product));
    fill('categorySuggestions', state.transactions.map((t) => t.category));
    fill('channelSuggestions', state.transactions.map((t) => t.channel));
    fill('salesRepSuggestions', state.transactions.map((t) => t.salesRep));
  }

  function renderTxCustomFields(txData = null) {
    const divider = document.getElementById('txCustomFieldsDivider');
    const container = document.getElementById('txCustomFieldsContainer');
    const activeCFs = state.customFields.filter((f) => f.enabled);

    if (!divider || !container) return;
    if (activeCFs.length === 0) {
      divider.style.display = 'none';
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    divider.style.display = 'block';
    container.style.display = 'grid';
    container.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';

    container.innerHTML = activeCFs
      .map((f) => {
        const currentVal = txData && txData.customFields && txData.customFields[f.key] !== undefined
          ? txData.customFields[f.key]
          : f.defaultValue !== undefined ? f.defaultValue : '';

        if (f.type === 'select') {
          const opts = (f.options || []).map(
            (opt) => `<option value="${U.escapeHtml(opt)}" ${String(currentVal) === String(opt) ? 'selected' : ''}>${U.escapeHtml(opt)}</option>`
          ).join('');
          return `
            <div class="form-group">
              <label class="form-label" for="txcf_${U.escapeHtml(f.key)}">${U.escapeHtml(f.label)}</label>
              <select class="select" id="txcf_${U.escapeHtml(f.key)}" data-cf-key="${U.escapeHtml(f.key)}">${opts}</select>
            </div>
          `;
        }
        if (f.type === 'checkbox') {
          return `
            <div class="form-group" style="justify-content:center;">
              <label class="form-label" style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" id="txcf_${U.escapeHtml(f.key)}" data-cf-key="${U.escapeHtml(f.key)}" ${currentVal ? 'checked' : ''} />
                <span>${U.escapeHtml(f.label)}</span>
              </label>
            </div>
          `;
        }
        const inputType = f.type === 'number' || f.type === 'currency' ? 'number' : 'text';
        return `
          <div class="form-group">
            <label class="form-label" for="txcf_${U.escapeHtml(f.key)}">${U.escapeHtml(f.label)}</label>
            <input class="input ${inputType === 'number' ? 'mono' : ''}" type="${inputType}" id="txcf_${U.escapeHtml(f.key)}" data-cf-key="${U.escapeHtml(f.key)}" value="${U.escapeHtml(currentVal)}" />
          </div>
        `;
      })
      .join('');
  }

  function openTransactionModal(editId = null) {
    const title = document.getElementById('txModalTitle');
    const submitBtn = document.getElementById('txSubmitBtn');
    const tx = editId ? state.transactions.find((t) => t.id === editId) : null;

    document.getElementById('txId').value = tx ? tx.id : '';
    document.getElementById('txDate').value = tx ? tx.date : U.getTodayISO();
    document.getElementById('txProduct').value = tx ? tx.product : '';
    document.getElementById('txCategory').value = tx ? tx.category : '';
    document.getElementById('txChannel').value = tx ? tx.channel : '';
    document.getElementById('txQty').value = tx ? tx.qty : 1;
    document.getElementById('txUnitPrice').value = tx ? tx.unitPrice : '';
    document.getElementById('txDiscount').value = tx ? tx.discount : 0;
    document.getElementById('txRevenue').value = tx ? tx.revenue : '';
    document.getElementById('txCost').value = tx ? tx.cost : '';
    document.getElementById('txSalesRep').value = tx ? tx.salesRep : '';
    document.getElementById('txNotes').value = tx ? tx.notes : '';

    renderTxCustomFields(tx);

    if (title) title.textContent = tx ? 'Edit Transaksi Penjualan' : 'Catat Transaksi Penjualan';
    if (submitBtn) submitBtn.textContent = tx ? 'Simpan Perubahan' : 'Simpan Transaksi';
    openModal('txModal');
  }

  function recalcTxRevenue() {
    const qty = Math.max(1, U.toNumber(document.getElementById('txQty').value, 1));
    const unitPrice = Math.max(0, U.toNumber(document.getElementById('txUnitPrice').value, 0));
    const discount = Math.max(0, U.toNumber(document.getElementById('txDiscount').value, 0));
    if (unitPrice > 0) {
      document.getElementById('txRevenue').value = Math.max(0, qty * unitPrice - discount);
    }
  }

  /* ========================================================================
     Event Bindings
     ======================================================================== */
  function switchView(viewName) {
    if (!VIEW_META[viewName]) return;
    ui.activeView = viewName;

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });

    const titleEl = document.getElementById('topbarTitle');
    const subEl = document.getElementById('topbarSubtitle');
    if (titleEl) titleEl.textContent = VIEW_META[viewName].title;
    if (subEl) subEl.textContent = VIEW_META[viewName].subtitle;

    // Close mobile sidebar
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebarOverlay')?.classList.remove('open');
  }

  function bindGlobalEvents() {
    // Sidebar Navigation
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('gotoStudioQuickBtn')?.addEventListener('click', () => switchView('studio'));

    // Mobile drawer
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    document.getElementById('menuToggleBtn')?.addEventListener('click', () => {
      sidebar?.classList.toggle('open');
      overlay?.classList.toggle('open');
    });
    overlay?.addEventListener('click', () => {
      sidebar?.classList.remove('open');
      overlay?.classList.remove('open');
    });

    // Theme Toggle
    document.getElementById('themeToggleBtn')?.addEventListener('click', () => {
      applyTheme(state.settings.theme === 'dark' ? 'light' : 'dark');
      S.saveState(state);
    });

    // Period Pickers & Apple-to-Apple MTD Toggle
    document.getElementById('activeMonthSelect')?.addEventListener('change', (e) => {
      state.settings.activeMonth = e.target.value;
      if (state.settings.compareMonth === state.settings.activeMonth) {
        state.settings.compareMonth = 'auto';
      }
      saveAndRender();
    });

    document.getElementById('compareMonthSelect')?.addEventListener('change', (e) => {
      state.settings.compareMonth = e.target.value;
      saveAndRender();
    });

    document.getElementById('mtdToggleInput')?.addEventListener('change', (e) => {
      state.settings.appleToApple = e.target.checked;
      saveAndRender();
    });

    // Overview Segmented Controls
    document.querySelectorAll('#trendMetricToggle .segmented-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.trendMetric = btn.dataset.metric;
        document.querySelectorAll('#trendMetricToggle .segmented-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderOverview(getCurrentContext());
      });
    });

    document.querySelectorAll('#pacingModeToggle .segmented-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.pacingMode = btn.dataset.mode;
        document.querySelectorAll('#pacingModeToggle .segmented-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderOverview(getCurrentContext());
      });
    });

    document.querySelectorAll('#driverDimToggle .segmented-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.driverDim = btn.dataset.dim;
        document.querySelectorAll('#driverDimToggle .segmented-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderOverview(getCurrentContext());
      });
    });

    // Breakdown View Controls
    document.querySelectorAll('#breakdownDimTabs .segmented-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.breakdownDim = btn.dataset.dim;
        document.querySelectorAll('#breakdownDimTabs .segmented-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderBreakdownView(getCurrentContext());
      });
    });

    document.getElementById('breakdownCustomFieldSelect')?.addEventListener('change', (e) => {
      if (e.target.value) {
        ui.breakdownDim = e.target.value;
        document.querySelectorAll('#breakdownDimTabs .segmented-btn').forEach((b) => b.classList.remove('active'));
        renderBreakdownView(getCurrentContext());
      }
    });

    document.getElementById('breakdownSearchInput')?.addEventListener('input', (e) => {
      ui.breakdownSearch = e.target.value;
      renderBreakdownView(getCurrentContext());
    });

    document.querySelectorAll('#breakdownTable th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (ui.breakdownSort.key === key) {
          ui.breakdownSort.dir = ui.breakdownSort.dir === 'desc' ? 'asc' : 'desc';
        } else {
          ui.breakdownSort = { key, dir: key === 'name' ? 'asc' : 'desc' };
        }
        renderBreakdownView(getCurrentContext());
      });
    });

    document.getElementById('exportBreakdownCsvBtn')?.addEventListener('click', () => {
      const ctx = getCurrentContext();
      const rows = A.getDimensionBreakdown(ctx.currentTxs, ctx.prevTxs, ui.breakdownDim);
      const headers = ['dimensi', 'omzet_kini', 'omzet_lalu', 'selisih_mom', 'mom_persen', 'profit', 'margin_persen', 'order', 'aov', 'porsi_persen'];
      const csvRows = rows.map((r) => [
        r.name, Math.round(r.curRevenue), Math.round(r.prevRevenue), Math.round(r.deltaRevenue),
        r.momPct !== null ? r.momPct.toFixed(2) : '', Math.round(r.curProfit), r.margin.toFixed(2),
        r.orders, Math.round(r.aov), r.share.toFixed(2)
      ]);
      U.downloadFile(
        `pantaumom_breakdown_${ui.breakdownDim.replace(':', '_')}_${ctx.activeMonth}.csv`,
        U.toCSV(headers, csvRows),
        'text/csv;charset=utf-8;'
      );
      showToast('Tabel breakdown berhasil diekspor ke CSV.');
    });

    // Transactions View Controls
    document.getElementById('txSearchInput')?.addEventListener('input', (e) => {
      ui.txSearch = e.target.value;
      renderTransactionsView(getCurrentContext());
    });
    document.getElementById('txMonthFilter')?.addEventListener('change', (e) => {
      ui.txMonthFilter = e.target.value;
      renderTransactionsView(getCurrentContext());
    });
    document.getElementById('txCategoryFilter')?.addEventListener('change', (e) => {
      ui.txCategoryFilter = e.target.value;
      renderTransactionsView(getCurrentContext());
    });
    document.getElementById('txChannelFilter')?.addEventListener('change', (e) => {
      ui.txChannelFilter = e.target.value;
      renderTransactionsView(getCurrentContext());
    });

    document.getElementById('txTableBody')?.addEventListener('click', (e) => {
      const editBtn = e.target.closest('[data-edit-tx]');
      if (editBtn) {
        openTransactionModal(editBtn.dataset.editTx);
        return;
      }
      const delBtn = e.target.closest('[data-delete-tx]');
      if (delBtn) {
        const id = delBtn.dataset.deleteTx;
        if (confirm('Hapus transaksi ini?')) {
          state.transactions = state.transactions.filter((t) => t.id !== id);
          saveAndRender();
          showToast('Transaksi dihapus.');
        }
      }
    });

    // Transaction Modal Open & Submit
    document.getElementById('openAddTxBtn')?.addEventListener('click', () => openTransactionModal(null));
    document.getElementById('txAddBtn')?.addEventListener('click', () => openTransactionModal(null));
    ['txQty', 'txUnitPrice', 'txDiscount'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', recalcTxRevenue);
    });

    document.getElementById('txForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = document.getElementById('txId').value;
      const cfValues = {};
      document.querySelectorAll('#txCustomFieldsContainer [data-cf-key]').forEach((input) => {
        const key = input.dataset.cfKey;
        cfValues[key] = input.type === 'checkbox' ? input.checked : input.value;
      });

      const txObj = S.normalizeTransaction(
        {
          id: editId || U.uid('tx'),
          date: document.getElementById('txDate').value,
          product: document.getElementById('txProduct').value,
          category: document.getElementById('txCategory').value,
          channel: document.getElementById('txChannel').value,
          qty: document.getElementById('txQty').value,
          unitPrice: document.getElementById('txUnitPrice').value,
          discount: document.getElementById('txDiscount').value,
          revenue: document.getElementById('txRevenue').value,
          cost: document.getElementById('txCost').value,
          salesRep: document.getElementById('txSalesRep').value,
          notes: document.getElementById('txNotes').value,
          customFields: cfValues
        },
        state.customFields
      );

      if (editId) {
        const idx = state.transactions.findIndex((t) => t.id === editId);
        if (idx !== -1) state.transactions[idx] = txObj;
        showToast('Perubahan transaksi disimpan.');
      } else {
        state.transactions.unshift(txObj);
        state.settings.activeMonth = U.getMonthKey(txObj.date);
        showToast('Transaksi penjualan berhasil dicatat.');
      }

      closeModal('txModal');
      saveAndRender();
    });

    // Feature Studio: Custom Fields
    const cfLabelInput = document.getElementById('cfLabel');
    const cfTypeSel = document.getElementById('cfType');
    cfLabelInput?.addEventListener('input', () => {
      const preview = document.getElementById('cfKeyPreview');
      if (preview) preview.textContent = cfLabelInput.value.trim() ? U.slugifyKey(cfLabelInput.value) : '—';
    });
    cfTypeSel?.addEventListener('change', () => {
      const grp = document.getElementById('cfOptionsGroup');
      if (grp) grp.style.display = cfTypeSel.value === 'select' ? 'flex' : 'none';
    });

    document.getElementById('customFieldForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const label = cfLabelInput.value.trim();
      const type = cfTypeSel.value;
      const key = U.slugifyKey(label);
      if (state.customFields.some((f) => f.key === key)) {
        showToast(`Field dengan key "${key}" sudah ada.`, 'warning');
        return;
      }
      const optionsRaw = document.getElementById('cfOptions').value;
      const options = type === 'select'
        ? optionsRaw.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const defaultRaw = document.getElementById('cfDefault').value.trim();
      const defaultValue = type === 'number' || type === 'currency'
        ? U.toNumber(defaultRaw, 0)
        : type === 'checkbox'
          ? defaultRaw.toLowerCase() === 'ya' || defaultRaw.toLowerCase() === 'true'
          : defaultRaw;

      state.customFields.push({
        id: U.uid('cf'),
        key,
        label,
        type,
        options,
        defaultValue,
        required: false,
        enabled: true
      });

      e.target.reset();
      document.getElementById('cfKeyPreview').textContent = '—';
      document.getElementById('cfOptionsGroup').style.display = 'none';
      saveAndRender();
      showToast(`Custom Field "${label}" berhasil ditambahkan.`);
    });

    document.getElementById('customFieldsList')?.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-toggle-cf]');
      if (toggle) {
        const cf = state.customFields.find((f) => f.id === toggle.dataset.toggleCf);
        if (cf) {
          cf.enabled = toggle.checked;
          saveAndRender();
        }
      }
    });

    document.getElementById('customFieldsList')?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-delete-cf]');
      if (del) {
        if (confirm('Hapus Custom Field ini?')) {
          state.customFields = state.customFields.filter((f) => f.id !== del.dataset.deleteCf);
          saveAndRender();
          showToast('Custom Field dihapus.');
        }
      }
    });

    // Feature Studio: Custom KPI Formula
    const ckFormulaInput = document.getElementById('ckFormula');
    const ckFormatSel = document.getElementById('ckFormat');
    ckFormulaInput?.addEventListener('input', () => updateFormulaLivePreview(getCurrentContext()));
    ckFormatSel?.addEventListener('change', () => updateFormulaLivePreview(getCurrentContext()));

    document.getElementById('formulaTokensBar')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-insert-token]');
      if (!chip || !ckFormulaInput) return;
      const token = chip.dataset.insertToken;
      const start = ckFormulaInput.selectionStart || ckFormulaInput.value.length;
      const end = ckFormulaInput.selectionEnd || ckFormulaInput.value.length;
      const cur = ckFormulaInput.value;
      ckFormulaInput.value = cur.slice(0, start) + token + cur.slice(end);
      ckFormulaInput.focus();
      updateFormulaLivePreview(getCurrentContext());
    });

    document.getElementById('formulaPresetSelect')?.addEventListener('change', (e) => {
      const idx = e.target.value;
      if (idx === '') return;
      const preset = F.FORMULA_PRESETS[Number(idx)];
      if (preset) {
        document.getElementById('ckName').value = preset.name;
        document.getElementById('ckFormula').value = preset.formula;
        document.getElementById('ckFormat').value = preset.format;
        document.getElementById('ckDirection').value = preset.goodDirection;
        document.getElementById('ckDesc').value = preset.description;
        updateFormulaLivePreview(getCurrentContext());
      }
      e.target.value = '';
    });

    document.getElementById('customKpiForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('ckName').value.trim();
      const formula = ckFormulaInput.value.trim();
      const ctx = getCurrentContext();
      const test = F.evaluate(formula, { metrics: ctx.current, transactions: ctx.currentTxs });
      if (!test.ok) {
        showToast(`Rumus tidak valid: ${test.error}`, 'error');
        return;
      }

      state.customKpis.push({
        id: U.uid('ckpi'),
        name,
        formula,
        format: ckFormatSel.value,
        goodDirection: document.getElementById('ckDirection').value,
        description: document.getElementById('ckDesc').value.trim(),
        enabled: true
      });

      e.target.reset();
      saveAndRender();
      showToast(`KPI Kustom "${name}" ditambahkan ke Dashboard.`);
    });

    document.getElementById('customKpisList')?.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-toggle-ck]');
      if (toggle) {
        const k = state.customKpis.find((item) => item.id === toggle.dataset.toggleCk);
        if (k) {
          k.enabled = toggle.checked;
          saveAndRender();
        }
      }
    });

    document.getElementById('customKpisList')?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-delete-ck]');
      if (del) {
        if (confirm('Hapus KPI Kustom ini?')) {
          state.customKpis = state.customKpis.filter((item) => item.id !== del.dataset.deleteCk);
          saveAndRender();
          showToast('KPI Kustom dihapus.');
        }
      }
    });

    // Plugins View Controls
    document.getElementById('pluginsRegistryGrid')?.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-toggle-plugin]');
      if (toggle) {
        P.setEnabled(toggle.dataset.togglePlugin, toggle.checked);
        showToast(`Plugin ${toggle.checked ? 'diaktifkan' : 'dinonaktifkan'}.`);
      }
    });

    document.getElementById('pluginsRegistryGrid')?.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('[data-remove-custom-plugin]');
      if (rmBtn) {
        const id = rmBtn.dataset.removeCustomPlugin;
        if (confirm(`Copot plugin kustom "${id}"?`)) {
          P.unregister(id);
          state.plugins.customScripts = (state.plugins.customScripts || []).filter((s) => s.id !== id);
          delete state.plugins.enabled[id];
          saveAndRender();
          showToast('Plugin kustom dicopot.');
        }
      }
    });

    document.getElementById('openCustomPluginModalBtn')?.addEventListener('click', () => {
      const ta = document.getElementById('customPluginCodeInput');
      if (ta && !ta.value.trim()) ta.value = P.SDK_EXAMPLE;
      openModal('customPluginModal');
    });

    document.getElementById('fillPluginSampleBtn')?.addEventListener('click', () => {
      document.getElementById('customPluginCodeInput').value = P.SDK_EXAMPLE;
    });

    document.getElementById('customPluginForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        const code = document.getElementById('customPluginCodeInput').value;
        const added = P.registerCustomPluginCode(code, true);
        closeModal('customPluginModal');
        renderAll();
        showToast(`Plugin "${added[0]}" berhasil dipasang dan diaktifkan!`);
      } catch (err) {
        showToast(`Gagal memasang plugin: ${err.message}`, 'error');
      }
    });

    // Data Import / Export Modal
    document.getElementById('openDataModalBtn')?.addEventListener('click', () => openModal('dataModal'));
    document.getElementById('topbarImportExportBtn')?.addEventListener('click', () => openModal('dataModal'));
    document.getElementById('txExportCsvBtn')?.addEventListener('click', () => {
      const ctx = getCurrentContext();
      const count = S.exportTransactionsCSV(state, ui.txMonthFilter === 'active' ? ctx.activeMonth : '');
      showToast(`${count} transaksi diekspor ke CSV.`);
    });

    document.getElementById('exportCsvActiveBtn')?.addEventListener('click', () => {
      const ctx = getCurrentContext();
      const count = S.exportTransactionsCSV(state, ctx.activeMonth);
      showToast(`${count} transaksi (${ctx.activeMonth}) diekspor ke CSV.`);
    });

    document.getElementById('exportCsvAllBtn')?.addEventListener('click', () => {
      const count = S.exportTransactionsCSV(state, '');
      showToast(`Seluruh ${count} transaksi diekspor ke CSV.`);
    });

    document.getElementById('exportJsonFullBtn')?.addEventListener('click', () => {
      const pluginData = P.collectExportData(getCurrentContext());
      S.exportWorkspaceJSON(state, pluginData);
      showToast('Backup workspace JSON lengkap berhasil diunduh.');
    });

    document.getElementById('downloadCsvTemplateBtn')?.addEventListener('click', () => {
      const headers = ['tanggal', 'produk', 'kategori', 'channel', 'qty', 'harga_satuan', 'diskon', 'omzet', 'hpp', 'sales_rep', 'catatan', 'cf_biaya_iklan', 'cf_kota_tujuan'];
      const sample = [
        [U.getTodayISO(), 'Kopi Arabika Gayo 500g', 'Kopi Biji', 'Shopee', 2, 145000, 10000, 280000, 156000, 'Raka Pratama', 'Contoh transaksi', 20000, 'Jabodetabek']
      ];
      U.downloadFile('template_impor_pantaumom.csv', U.toCSV(headers, sample), 'text/csv;charset=utf-8;');
      showToast('Template CSV diunduh.');
    });

    document.getElementById('triggerImportCsvBtn')?.addEventListener('click', () => {
      document.getElementById('csvFileInput')?.click();
    });

    document.getElementById('csvFileInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = S.parseImportedCSV(reader.result, state.customFields);
          const mode = document.getElementById('importModeSelect').value;
          if (mode === 'replace') {
            state.transactions = imported;
          } else {
            state.transactions = [...imported, ...state.transactions];
          }
          ensureValidActiveMonth();
          closeModal('dataModal');
          saveAndRender();
          showToast(`${imported.length} transaksi berhasil diimpor dari CSV!`);
        } catch (err) {
          showToast(`Impor CSV gagal: ${err.message}`, 'error');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    document.getElementById('triggerImportJsonBtn')?.addEventListener('click', () => {
      document.getElementById('jsonFileInput')?.click();
    });

    document.getElementById('jsonFileInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const restored = S.parseImportedJSON(reader.result);
          state = {
            ...state,
            ...restored
          };
          applyTheme(state.settings.theme || 'light');
          ensureValidActiveMonth();
          closeModal('dataModal');
          saveAndRender();
          showToast(`Backup JSON dipulihkan (${state.transactions.length} transaksi).`);
        } catch (err) {
          showToast(`Restore JSON gagal: ${err.message}`, 'error');
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    document.getElementById('seedDemoDataBtn')?.addEventListener('click', () => {
      if (confirm('Muat ulang data demo 7 bulan? Transaksi saat ini akan diganti dengan data sampel.')) {
        const seeded = S.generateSampleTransactions();
        state.transactions = seeded.transactions;
        state.settings.activeMonth = seeded.recommendedMonth;
        state.settings.compareMonth = 'auto';
        closeModal('dataModal');
        saveAndRender();
        showToast('Data demo 7 bulan berhasil dimuat.');
      }
    });

    document.getElementById('clearAllDataBtn')?.addEventListener('click', () => {
      if (confirm('Yakin ingin mengosongkan SEMUA data transaksi? Pastikan Anda sudah membuat backup JSON/CSV.')) {
        state.transactions = [];
        state.settings.activeMonth = U.getTodayISO().slice(0, 7);
        state.settings.compareMonth = 'auto';
        closeModal('dataModal');
        saveAndRender();
        showToast('Semua data transaksi telah dikosongkan.', 'warning');
      }
    });

    // Modal close buttons & backdrop click & Escape key
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.remove('open');
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
