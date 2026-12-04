/* ==========================================================================
   PantauMoM — Month-over-Month (MoM) Analytics & Auto-Insights Engine
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});

  function getAvailableMonths(transactions) {
    const U = PantauMoM.Utils;
    const set = new Set();
    for (const tx of transactions) {
      const mk = U.getMonthKey(tx.date);
      if (mk) set.add(mk);
    }
    const todayMk = U.getTodayISO().slice(0, 7);
    if (set.size === 0) set.add(todayMk);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }

  function computePeriodMetrics(transactions) {
    let revenue = 0;
    let grossRevenue = 0;
    let cost = 0;
    let discount = 0;
    let qty = 0;
    const orders = transactions.length;

    for (const tx of transactions) {
      const rev = Number(tx.revenue) || 0;
      const disc = Number(tx.discount) || 0;
      const c = Number(tx.cost) || 0;
      const q = Number(tx.qty) || 1;
      revenue += rev;
      discount += disc;
      grossRevenue += rev + disc;
      cost += c;
      qty += q;
    }

    const profit = revenue - cost;
    const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
    const aov = orders > 0 ? revenue / orders : 0;
    const avgQtyPerOrder = orders > 0 ? qty / orders : 0;

    return {
      revenue,
      grossRevenue,
      cost,
      discount,
      profit,
      margin,
      orders,
      qty,
      aov,
      avgQtyPerOrder
    };
  }

  function getComparisonData(transactions, activeMonth, compareMonthOption = 'auto', appleToApple = false) {
    const U = PantauMoM.Utils;
    const prevMonth = compareMonthOption === 'auto' || !compareMonthOption
      ? U.getPrevMonthKey(activeMonth)
      : compareMonthOption;

    const currentAll = transactions.filter((t) => U.getMonthKey(t.date) === activeMonth);
    const prevAll = transactions.filter((t) => U.getMonthKey(t.date) === prevMonth);

    // Determine MTD cutoff day for Apple-to-Apple comparison
    const todayISO = U.getTodayISO();
    const todayMonth = todayISO.slice(0, 7);
    const maxDataDay = currentAll.reduce((mx, t) => Math.max(mx, U.getDayOfMonth(t.date)), 0);
    const daysInActive = U.getDaysInMonth(activeMonth);
    let cutoffDay = daysInActive;

    if (activeMonth === todayMonth) {
      cutoffDay = Math.max(U.getDayOfMonth(todayISO), maxDataDay || 1);
    } else if (maxDataDay > 0 && maxDataDay < daysInActive) {
      cutoffDay = maxDataDay;
    }

    const currentTxs = appleToApple
      ? currentAll.filter((t) => U.getDayOfMonth(t.date) <= cutoffDay)
      : currentAll;

    const prevTxs = appleToApple
      ? prevAll.filter((t) => U.getDayOfMonth(t.date) <= cutoffDay)
      : prevAll;

    const current = computePeriodMetrics(currentTxs);
    const previous = computePeriodMetrics(prevTxs);

    const mom = {
      revenue: U.calcMoM(current.revenue, previous.revenue),
      profit: U.calcMoM(current.profit, previous.profit),
      margin: {
        delta: current.margin - previous.margin, // percentage points
        pct: U.calcMoM(current.margin, previous.margin).pct,
        status: Math.abs(current.margin - previous.margin) < 0.05
          ? 'flat'
          : current.margin > previous.margin ? 'up' : 'down'
      },
      orders: U.calcMoM(current.orders, previous.orders),
      aov: U.calcMoM(current.aov, previous.aov),
      qty: U.calcMoM(current.qty, previous.qty)
    };

    return {
      activeMonth,
      prevMonth,
      appleToApple,
      cutoffDay,
      daysInActive,
      currentTxs,
      prevTxs,
      currentAll,
      prevAll,
      current,
      previous,
      mom
    };
  }

  function getMonthlyTrend(transactions, maxMonths = 12) {
    const U = PantauMoM.Utils;
    const byMonth = new Map();

    for (const tx of transactions) {
      const mk = U.getMonthKey(tx.date);
      if (!mk) continue;
      if (!byMonth.has(mk)) byMonth.set(mk, []);
      byMonth.get(mk).push(tx);
    }

    const sortedKeys = Array.from(byMonth.keys()).sort((a, b) => a.localeCompare(b));
    const slicedKeys = sortedKeys.slice(-maxMonths);

    return slicedKeys.map((mk) => {
      const curMetrics = computePeriodMetrics(byMonth.get(mk) || []);
      const prevKey = U.getPrevMonthKey(mk);
      const hasPrev = byMonth.has(prevKey);
      const prevMetrics = hasPrev ? computePeriodMetrics(byMonth.get(prevKey)) : null;

      return {
        monthKey: mk,
        label: U.formatMonthLabel(mk, true),
        fullLabel: U.formatMonthLabel(mk, false),
        metrics: curMetrics,
        momPct: {
          revenue: prevMetrics ? U.calcMoM(curMetrics.revenue, prevMetrics.revenue).pct : null,
          profit: prevMetrics ? U.calcMoM(curMetrics.profit, prevMetrics.profit).pct : null,
          orders: prevMetrics ? U.calcMoM(curMetrics.orders, prevMetrics.orders).pct : null,
          aov: prevMetrics ? U.calcMoM(curMetrics.aov, prevMetrics.aov).pct : null
        },
        momDelta: {
          revenue: prevMetrics ? curMetrics.revenue - prevMetrics.revenue : null,
          profit: prevMetrics ? curMetrics.profit - prevMetrics.profit : null,
          orders: prevMetrics ? curMetrics.orders - prevMetrics.orders : null,
          aov: prevMetrics ? curMetrics.aov - prevMetrics.aov : null
        }
      };
    });
  }

  function getDailyPacing(currentAllTxs, prevAllTxs, activeMonth, prevMonth) {
    const U = PantauMoM.Utils;
    const daysInActive = U.getDaysInMonth(activeMonth);
    const daysInPrev = U.getDaysInMonth(prevMonth);
    const todayISO = U.getTodayISO();
    const isCurrentCalMonth = activeMonth === todayISO.slice(0, 7);

    const curDailyRev = new Array(32).fill(0);
    const prevDailyRev = new Array(32).fill(0);
    const curDailyOrders = new Array(32).fill(0);
    const prevDailyOrders = new Array(32).fill(0);

    let lastDataDay = 0;
    for (const tx of currentAllTxs) {
      const d = U.getDayOfMonth(tx.date);
      curDailyRev[d] += Number(tx.revenue) || 0;
      curDailyOrders[d] += 1;
      if (d > lastDataDay) lastDataDay = d;
    }

    for (const tx of prevAllTxs) {
      const d = U.getDayOfMonth(tx.date);
      prevDailyRev[d] += Number(tx.revenue) || 0;
      prevDailyOrders[d] += 1;
    }

    const elapsedDay = isCurrentCalMonth
      ? Math.min(daysInActive, Math.max(U.getDayOfMonth(todayISO), lastDataDay || 1))
      : daysInActive;

    const days = [];
    let curCum = 0;
    let prevCum = 0;
    let peakDay = { day: 1, revenue: 0 };

    for (let d = 1; d <= 31; d++) {
      const inActiveMonth = d <= daysInActive;
      const inPrevMonth = d <= daysInPrev;
      const isElapsed = d <= elapsedDay;

      if (inActiveMonth && isElapsed) {
        curCum += curDailyRev[d];
        if (curDailyRev[d] > peakDay.revenue) {
          peakDay = { day: d, revenue: curDailyRev[d] };
        }
      }
      if (inPrevMonth) {
        prevCum += prevDailyRev[d];
      }

      days.push({
        day: d,
        inActiveMonth,
        inPrevMonth,
        isElapsed,
        curDaily: inActiveMonth && isElapsed ? curDailyRev[d] : null,
        prevDaily: inPrevMonth ? prevDailyRev[d] : null,
        curCum: inActiveMonth && isElapsed ? curCum : null,
        prevCum: inPrevMonth ? prevCum : null,
        curOrders: inActiveMonth && isElapsed ? curDailyOrders[d] : 0,
        prevOrders: inPrevMonth ? prevDailyOrders[d] : 0
      });
    }

    const curAtCutoff = days[elapsedDay - 1]?.curCum || 0;
    const prevAtCutoff = days[Math.min(elapsedDay, daysInPrev) - 1]?.prevCum || 0;
    const prevFullTotal = days[daysInPrev - 1]?.prevCum || 0;
    const avgDaily = elapsedDay > 0 ? curAtCutoff / elapsedDay : 0;
    const projectedEOM = avgDaily * daysInActive;
    const pacingMoM = U.calcMoM(curAtCutoff, prevAtCutoff);
    const projectedVsPrevMoM = U.calcMoM(projectedEOM, prevFullTotal);

    return {
      days,
      daysInActive,
      daysInPrev,
      elapsedDay,
      isPartialMonth: elapsedDay < daysInActive,
      curAtCutoff,
      prevAtCutoff,
      prevFullTotal,
      avgDaily,
      projectedEOM,
      pacingMoM,
      projectedVsPrevMoM,
      peakDay
    };
  }

  function extractDimensionKey(tx, dimension) {
    const U = PantauMoM.Utils;
    if (dimension === 'product') return tx.product || 'Tanpa Produk';
    if (dimension === 'category') return tx.category || 'Umum';
    if (dimension === 'channel') return tx.channel || 'Langsung';
    if (dimension === 'salesRep') return tx.salesRep || 'Tanpa PIC';
    if (dimension === 'weekly') {
      const day = U.getDayOfMonth(tx.date);
      if (day <= 7) return 'Minggu 1 (Tgl 1–7)';
      if (day <= 14) return 'Minggu 2 (Tgl 8–14)';
      if (day <= 21) return 'Minggu 3 (Tgl 15–21)';
      if (day <= 28) return 'Minggu 4 (Tgl 22–28)';
      return 'Minggu 5 (Tgl 29–31)';
    }
    if (dimension.startsWith('cf:')) {
      const key = dimension.slice(3);
      const val = tx.customFields ? tx.customFields[key] : '';
      if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
      return val !== undefined && val !== null && String(val).trim() !== ''
        ? String(val)
        : '(Kosong)';
    }
    return 'Lainnya';
  }

  function getDimensionBreakdown(currentTxs, prevTxs, dimension = 'product') {
    const U = PantauMoM.Utils;
    const groups = new Map();

    // Ensure consistent ordering for weekly buckets
    if (dimension === 'weekly') {
      [
        'Minggu 1 (Tgl 1–7)',
        'Minggu 2 (Tgl 8–14)',
        'Minggu 3 (Tgl 15–21)',
        'Minggu 4 (Tgl 22–28)',
        'Minggu 5 (Tgl 29–31)'
      ].forEach((wk) => groups.set(wk, { cur: [], prev: [] }));
    }

    for (const tx of currentTxs) {
      const k = extractDimensionKey(tx, dimension);
      if (!groups.has(k)) groups.set(k, { cur: [], prev: [] });
      groups.get(k).cur.push(tx);
    }

    for (const tx of prevTxs) {
      const k = extractDimensionKey(tx, dimension);
      if (!groups.has(k)) groups.set(k, { cur: [], prev: [] });
      groups.get(k).prev.push(tx);
    }

    const totalCurRev = currentTxs.reduce((s, t) => s + (Number(t.revenue) || 0), 0);

    const rows = [];
    for (const [name, bucket] of groups.entries()) {
      const curM = computePeriodMetrics(bucket.cur);
      const prevM = computePeriodMetrics(bucket.prev);
      const revMoM = U.calcMoM(curM.revenue, prevM.revenue);
      const profitMoM = U.calcMoM(curM.profit, prevM.profit);
      const share = totalCurRev > 0 ? (curM.revenue / totalCurRev) * 100 : 0;

      rows.push({
        name,
        curRevenue: curM.revenue,
        prevRevenue: prevM.revenue,
        deltaRevenue: revMoM.delta,
        momPct: revMoM.pct,
        momStatus: revMoM.status,
        curProfit: curM.profit,
        prevProfit: prevM.profit,
        deltaProfit: profitMoM.delta,
        margin: curM.margin,
        marginDeltaPP: curM.margin - prevM.margin,
        orders: curM.orders,
        prevOrders: prevM.orders,
        qty: curM.qty,
        aov: curM.aov,
        share
      });
    }

    if (dimension !== 'weekly') {
      rows.sort((a, b) => b.curRevenue - a.curRevenue);
    }

    return rows;
  }

  function getVarianceDrivers(comparison, dimension = 'product') {
    const { current, previous, currentTxs, prevTxs } = comparison;

    // Exact Price-Volume Decomposition:
    // Rev_cur - Rev_prev = (Orders_cur - Orders_prev)*AOV_prev + (AOV_cur - AOV_prev)*Orders_cur
    const totalDelta = current.revenue - previous.revenue;
    const volumeImpact = (current.orders - previous.orders) * previous.aov;
    const aovImpact = (current.aov - previous.aov) * current.orders;

    const breakdown = getDimensionBreakdown(currentTxs, prevTxs, dimension);
    const nonZero = breakdown.filter((r) => Math.abs(r.deltaRevenue) > 0);
    const positiveDrivers = nonZero
      .filter((r) => r.deltaRevenue > 0)
      .sort((a, b) => b.deltaRevenue - a.deltaRevenue);
    const negativeDrivers = nonZero
      .filter((r) => r.deltaRevenue < 0)
      .sort((a, b) => a.deltaRevenue - b.deltaRevenue);

    // Combined ranked drivers for tornado/bridge view (top 4 gainers + top 4 decliners)
    const combined = [
      ...positiveDrivers.slice(0, 4),
      ...negativeDrivers.slice(0, 4)
    ].sort((a, b) => b.deltaRevenue - a.deltaRevenue);

    return {
      dimension,
      totalDelta,
      volumeImpact,
      aovImpact,
      positiveDrivers,
      negativeDrivers,
      combined
    };
  }

  function generateAutoInsights(comparison, pacing, driversByDim, pluginInsights = []) {
    const U = PantauMoM.Utils;
    const { current, previous, mom, activeMonth, prevMonth } = comparison;
    const insights = [];

    if (current.orders === 0 && previous.orders === 0) {
      insights.push({
        type: 'info',
        title: 'Belum Ada Transaksi pada Periode Ini',
        text: `Mulai catat transaksi penjualan atau impor CSV untuk melihat perbandingan MoM ${U.formatMonthLabel(activeMonth)} vs ${U.formatMonthLabel(prevMonth)}.`
      });
      return insights;
    }

    // 1. Headline Growth & Price-Volume Decomposition
    const revDelta = mom.revenue.delta;
    const revPctStr = mom.revenue.pct !== null ? U.formatPercent(mom.revenue.pct, 1, true) : 'Baru';
    const pvm = driversByDim.product;
    const mainMechanism = Math.abs(pvm.volumeImpact) >= Math.abs(pvm.aovImpact)
      ? `perubahan volume order (${U.formatSignedDelta(pvm.volumeImpact, 'currency')})`
      : `perubahan nilai rata-rata order/AOV (${U.formatSignedDelta(pvm.aovImpact, 'currency')})`;

    insights.push({
      type: revDelta >= 0 ? 'positive' : 'negative',
      title: revDelta >= 0 ? `Omzet Tumbuh ${revPctStr} MoM` : `Omzet Terkoreksi ${revPctStr} MoM`,
      text: `Omzet ${U.formatMonthLabel(activeMonth, true)} mencapai ${U.formatIDR(current.revenue, true)} (${U.formatSignedDelta(revDelta, 'currency')} vs ${U.formatMonthLabel(prevMonth, true)}), terutama didorong oleh ${mainMechanism}.`
    });

    // 2. Margin Quality Insight
    const mDeltaPP = mom.margin.delta;
    if (Math.abs(mDeltaPP) >= 0.8 && previous.revenue > 0) {
      if (mDeltaPP < -0.8) {
        insights.push({
          type: 'warning',
          title: `Tekanan Margin (${U.formatPP(mDeltaPP)})`,
          text: `Margin turun dari ${U.formatPercent(previous.margin)} ke ${U.formatPercent(current.margin)}. Evaluasi besaran diskon atau bauran produk ber-HPP tinggi.`
        });
      } else {
        insights.push({
          type: 'positive',
          title: `Ekspansi Margin Sehat (${U.formatPP(mDeltaPP)})`,
          text: `Efisiensi profitabilitas meningkat ke ${U.formatPercent(current.margin)} menghasilkan tambahan laba ${U.formatSignedDelta(mom.profit.delta, 'currency')} dibanding bulan lalu.`
        });
      }
    }

    // 3. Top Positive & Negative Driver (Product / Channel)
    const topPosProd = driversByDim.product.positiveDrivers[0];
    const topNegProd = driversByDim.product.negativeDrivers[0];
    if (topPosProd) {
      insights.push({
        type: 'positive',
        title: `Motor Pertumbuhan: ${topPosProd.name}`,
        text: `Menyumbang kenaikan terbesar sebesar +${U.formatIDR(topPosProd.deltaRevenue, true)} (${topPosProd.momPct !== null ? U.formatPercent(topPosProd.momPct, 1, true) : 'produk baru'}) dengan porsi ${U.formatPercent(topPosProd.share)} dari total omzet.`
      });
    }
    if (topNegProd && Math.abs(topNegProd.deltaRevenue) > current.revenue * 0.03) {
      insights.push({
        type: 'negative',
        title: `Perlu Perhatian: ${topNegProd.name}`,
        text: `Mengalami penurunan terdalam sebesar ${U.formatIDR(topNegProd.deltaRevenue, true)} (${U.formatPercent(topNegProd.momPct, 1, true)} MoM). Cek ketersediaan stok atau promosi kompetitor.`
      });
    }

    // 4. Channel Concentration Risk or Channel Star
    const chRows = getDimensionBreakdown(comparison.currentTxs, comparison.prevTxs, 'channel');
    if (chRows.length > 0 && chRows[0].share >= 50) {
      insights.push({
        type: 'warning',
        title: `Konsentrasi Tinggi di ${chRows[0].name}`,
        text: `${U.formatPercent(chRows[0].share)} omzet berasal dari 1 channel (${chRows[0].name}). Pertimbangkan diversifikasi kanal agar risiko penurunan trafik lebih terjaga.`
      });
    } else if (driversByDim.channel.positiveDrivers[0]) {
      const topCh = driversByDim.channel.positiveDrivers[0];
      insights.push({
        type: 'info',
        title: `Kanal Terkuat: ${topCh.name}`,
        text: `Channel ${topCh.name} tumbuh +${U.formatIDR(topCh.deltaRevenue, true)} (${topCh.momPct !== null ? U.formatPercent(topCh.momPct, 1, true) : 'baru'}) dengan ${topCh.orders} order bulan ini.`
      });
    }

    // 5. Pacing & Run-rate Insight
    if (pacing.isPartialMonth && pacing.curAtCutoff > 0) {
      insights.push({
        type: pacing.projectedEOM >= pacing.prevFullTotal ? 'info' : 'warning',
        title: `Proyeksi Akhir Bulan (Run-Rate Tgl ${pacing.elapsedDay})`,
        text: `Dengan rata-rata ${U.formatIDR(pacing.avgDaily, true)}/hari, omzet diproyeksikan menutup bulan di ${U.formatIDR(pacing.projectedEOM, true)} (${pacing.projectedVsPrevMoM.pct !== null ? U.formatPercent(pacing.projectedVsPrevMoM.pct, 1, true) : 'N/A'} vs total ${U.formatMonthLabel(prevMonth, true)}).`
      });
    } else if (pacing.peakDay && pacing.peakDay.revenue > 0) {
      insights.push({
        type: 'info',
        title: `Hari Puncak Penjualan: Tanggal ${pacing.peakDay.day}`,
        text: `Penjualan harian tertinggi terjadi pada tanggal ${pacing.peakDay.day} sebesar ${U.formatIDR(pacing.peakDay.revenue, true)} dengan rata-rata harian ${U.formatIDR(pacing.avgDaily, true)}.`
      });
    }

    // Append insights contributed by active plugins
    if (Array.isArray(pluginInsights)) {
      for (const pi of pluginInsights) {
        if (pi && pi.title && pi.text) insights.push(pi);
      }
    }

    return insights;
  }

  PantauMoM.Analytics = {
    getAvailableMonths,
    computePeriodMetrics,
    getComparisonData,
    getMonthlyTrend,
    getDailyPacing,
    getDimensionBreakdown,
    getVarianceDrivers,
    generateAutoInsights
  };
})(window);
