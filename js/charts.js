/* ==========================================================================
   PantauMoM — Pure SVG Interactive Charts (Zero External Dependencies)
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});

  let tooltipEl = null;

  function ensureTooltip() {
    if (!tooltipEl) {
      tooltipEl = document.getElementById('chartTooltip');
      if (!tooltipEl) {
        tooltipEl = document.createElement('div');
        tooltipEl.id = 'chartTooltip';
        tooltipEl.className = 'chart-tooltip';
        document.body.appendChild(tooltipEl);
      }
    }
    return tooltipEl;
  }

  function showTooltip(evt, html) {
    const el = ensureTooltip();
    el.innerHTML = html;
    el.classList.add('visible');

    const pad = 14;
    const rect = el.getBoundingClientRect();
    let x = evt.clientX + pad;
    let y = evt.clientY - rect.height / 2;

    if (x + rect.width > window.innerWidth - 10) {
      x = evt.clientX - rect.width - pad;
    }
    if (y < 10) y = 10;
    if (y + rect.height > window.innerHeight - 10) {
      y = window.innerHeight - rect.height - 10;
    }

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  function hideTooltip() {
    const el = ensureTooltip();
    el.classList.remove('visible');
  }

  function niceMax(val) {
    if (!val || val <= 0) return 10;
    const exp = Math.floor(Math.log10(val));
    const pow = Math.pow(10, exp);
    const frac = val / pow;
    let nice = 10;
    if (frac <= 1.2) nice = 1.2;
    else if (frac <= 1.5) nice = 1.5;
    else if (frac <= 2) nice = 2;
    else if (frac <= 2.5) nice = 2.5;
    else if (frac <= 3) nice = 3;
    else if (frac <= 4) nice = 4;
    else if (frac <= 5) nice = 5;
    else if (frac <= 6) nice = 6;
    else if (frac <= 8) nice = 8;
    return nice * pow;
  }

  function formatAxisValue(val, metric) {
    const U = PantauMoM.Utils;
    if (metric === 'orders') return U.formatNumber(val, 0);
    const abs = Math.abs(val);
    if (abs >= 1e9) return `${(val / 1e9).toFixed(1)}M`;
    if (abs >= 1e6) return `${(val / 1e6).toFixed(1)}jt`;
    if (abs >= 1e3) return `${Math.round(val / 1e3)}rb`;
    return `${Math.round(val)}`;
  }

  /* 1. Monthly Trend Combo Chart (Bars for Metric + Line for MoM %) */
  function renderMonthlyTrendChart(container, series, metric = 'revenue', activeMonth = '', onSelectMonth) {
    const U = PantauMoM.Utils;
    if (!container) return;

    if (!series || series.length === 0) {
      container.innerHTML = '<div class="empty-state"><strong>Belum ada data tren bulanan</strong>Tambahkan transaksi untuk melihat grafik tren dan pertumbuhan MoM %.</div>';
      return;
    }

    const W = 760;
    const H = 290;
    const pad = { top: 24, right: 56, bottom: 38, left: 60 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const values = series.map((s) => s.metrics[metric] || 0);
    const momPcts = series.map((s) => s.momPct[metric]);

    const maxBar = niceMax(Math.max(...values, 1));

    const validPcts = momPcts.filter((v) => v !== null && Number.isFinite(v));
    const maxAbsPct = validPcts.length
      ? Math.max(20, Math.ceil(Math.max(...validPcts.map((v) => Math.abs(v))) / 10) * 10)
      : 30;
    const minPct = -maxAbsPct;
    const maxPct = maxAbsPct;

    const yBar = (v) => pad.top + plotH - (Math.max(0, v) / maxBar) * plotH;
    const yPct = (p) => pad.top + plotH - ((p - minPct) / (maxPct - minPct)) * plotH;

    const stepX = plotW / Math.max(series.length, 1);
    const barW = Math.min(44, Math.max(16, stepX * 0.48));

    // Horizontal gridlines (4 ticks)
    let gridHtml = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const ratio = i / ticks;
      const y = pad.top + plotH - ratio * plotH;
      const val = maxBar * ratio;
      const pctTick = minPct + (maxPct - minPct) * ratio;

      gridHtml += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--chart-grid)" stroke-dasharray="${i === 0 ? 'none' : '3 3'}" />`;
      gridHtml += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--text-muted)" class="mono">${U.escapeHtml(formatAxisValue(val, metric))}</text>`;
      gridHtml += `<text x="${W - pad.right + 8}" y="${y + 4}" text-anchor="start" font-size="10.5" fill="var(--chart-line-mom)" class="mono">${pctTick > 0 ? '+' : ''}${Math.round(pctTick)}%</text>`;
    }

    // Zero line for MoM %
    const zeroY = yPct(0);
    gridHtml += `<line x1="${pad.left}" y1="${zeroY}" x2="${W - pad.right}" y2="${zeroY}" stroke="var(--chart-line-mom)" stroke-opacity="0.28" stroke-dasharray="4 4" />`;

    // Bars & Labels
    let barsHtml = '';
    const linePts = [];

    series.forEach((s, idx) => {
      const cx = pad.left + stepX * idx + stepX / 2;
      const v = s.metrics[metric] || 0;
      const topY = yBar(v);
      const h = Math.max(2, pad.top + plotH - topY);
      const isActive = s.monthKey === activeMonth;
      const fill = isActive ? 'var(--chart-bar-active)' : 'var(--chart-bar)';
      const opacity = isActive ? '1' : '0.68';

      barsHtml += `
        <g class="trend-bar-group" data-idx="${idx}" style="cursor:pointer;">
          <rect x="${cx - barW / 2}" y="${topY}" width="${barW}" height="${h}" rx="5" fill="${fill}" fill-opacity="${opacity}" />
          ${isActive ? `<rect x="${cx - barW / 2}" y="${topY}" width="${barW}" height="3.5" rx="2" fill="#f59e0b" />` : ''}
          <text x="${cx}" y="${H - 14}" text-anchor="middle" font-size="11" font-weight="${isActive ? '700' : '500'}" fill="${isActive ? 'var(--text-primary)' : 'var(--text-muted)'}">${U.escapeHtml(s.label)}</text>
        </g>
      `;

      const p = s.momPct[metric];
      if (p !== null && Number.isFinite(p)) {
        linePts.push({ x: cx, y: yPct(p), idx, pct: p });
      }
    });

    // MoM % Line Path
    let lineHtml = '';
    if (linePts.length > 0) {
      const pathD = linePts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
      lineHtml += `<path d="${pathD}" fill="none" stroke="var(--chart-line-mom)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />`;
      for (const pt of linePts) {
        lineHtml += `<circle cx="${pt.x}" cy="${pt.y}" r="4.2" fill="var(--bg-surface)" stroke="var(--chart-line-mom)" stroke-width="2.4" class="trend-dot" data-idx="${pt.idx}" style="cursor:pointer;" />`;
      }
    }

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik Tren Bulanan dan Pertumbuhan MoM">
        ${gridHtml}
        ${barsHtml}
        ${lineHtml}
      </svg>
    `;

    const metricNames = {
      revenue: 'Omzet',
      profit: 'Profit',
      orders: 'Order',
      aov: 'AOV'
    };

    const fmtVal = (v) => (metric === 'orders' ? `${U.formatNumber(v)} order` : U.formatIDR(v));

    container.querySelectorAll('.trend-bar-group, .trend-dot').forEach((el) => {
      const idx = Number(el.dataset.idx);
      const item = series[idx];
      if (!item) return;

      el.addEventListener('mousemove', (evt) => {
        const val = item.metrics[metric] || 0;
        const pct = item.momPct[metric];
        const delta = item.momDelta[metric];
        const pctColor = pct === null ? '#cbd5e1' : pct >= 0 ? '#34d399' : '#f87171';
        showTooltip(
          evt,
          `
          <div class="tooltip-title">${U.escapeHtml(item.fullLabel)}</div>
          <div class="tooltip-row"><span>${metricNames[metric] || metric}:</span><span>${U.escapeHtml(fmtVal(val))}</span></div>
          <div class="tooltip-row"><span>MoM %:</span><span style="color:${pctColor}">${pct !== null ? U.formatPercent(pct, 1, true) : 'Bulan awal'}</span></div>
          ${delta !== null ? `<div class="tooltip-row"><span>Selisih MoM:</span><span>${U.escapeHtml(metric === 'orders' ? U.formatSignedDelta(delta, 'number') : U.formatSignedDelta(delta, 'currency'))}</span></div>` : ''}
          <div style="font-size:0.7rem;color:#94a3b8;margin-top:5px;">Klik untuk fokus bulan ini</div>
          `
        );
      });
      el.addEventListener('mouseleave', hideTooltip);
      el.addEventListener('click', () => {
        hideTooltip();
        if (typeof onSelectMonth === 'function') onSelectMonth(item.monthKey);
      });
    });
  }

  /* 2. Daily Pacing Chart (Day 1 - 31: Cumulative or Daily) */
  function renderDailyPacingChart(container, pacing, mode = 'cumulative', activeLabel = 'Bulan Ini', prevLabel = 'Bulan Lalu') {
    const U = PantauMoM.Utils;
    if (!container || !pacing) return;

    const W = 720;
    const H = 265;
    const pad = { top: 20, right: 24, bottom: 34, left: 60 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const isCum = mode === 'cumulative';
    const curArr = pacing.days.map((d) => (isCum ? d.curCum : d.curDaily));
    const prevArr = pacing.days.map((d) => (isCum ? d.prevCum : d.prevDaily));

    const allVals = [
      ...curArr.filter((v) => v !== null),
      ...prevArr.filter((v) => v !== null),
      isCum && pacing.isPartialMonth ? pacing.projectedEOM : 0
    ];
    const maxY = niceMax(Math.max(...allVals, 1000));

    const xDay = (day) => pad.left + ((day - 1) / 30) * plotW;
    const yVal = (v) => pad.top + plotH - (Math.max(0, v) / maxY) * plotH;

    // Gridlines
    let gridHtml = '';
    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const y = pad.top + plotH - ratio * plotH;
      gridHtml += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--chart-grid)" stroke-dasharray="${i === 0 ? 'none' : '3 3'}" />`;
      gridHtml += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--text-muted)" class="mono">${U.escapeHtml(formatAxisValue(maxY * ratio, 'revenue'))}</text>`;
    }

    // X-axis day ticks (1, 5, 10, 15, 20, 25, 31)
    [1, 5, 10, 15, 20, 25, 31].forEach((d) => {
      const x = xDay(d);
      gridHtml += `<text x="${x}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)" class="mono">Tgl ${d}</text>`;
    });

    // Previous month path
    const prevPts = pacing.days
      .filter((d) => (isCum ? d.prevCum !== null : d.prevDaily !== null))
      .map((d) => ({ x: xDay(d.day), y: yVal(isCum ? d.prevCum : d.prevDaily) }));
    const prevPath = prevPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    // Current month path + area
    const curPts = pacing.days
      .filter((d) => (isCum ? d.curCum !== null : d.curDaily !== null))
      .map((d) => ({ x: xDay(d.day), y: yVal(isCum ? d.curCum : d.curDaily), day: d.day }));
    const curPath = curPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    let areaPath = '';
    if (curPts.length > 1) {
      const baseY = pad.top + plotH;
      areaPath = `${curPath} L ${curPts[curPts.length - 1].x.toFixed(1)} ${baseY} L ${curPts[0].x.toFixed(1)} ${baseY} Z`;
    }

    // Projected run-rate dashed segment for partial cumulative month
    let projHtml = '';
    if (isCum && pacing.isPartialMonth && curPts.length > 0) {
      const last = curPts[curPts.length - 1];
      const endX = xDay(pacing.daysInActive);
      const endY = yVal(pacing.projectedEOM);
      projHtml = `
        <line x1="${last.x}" y1="${last.y}" x2="${endX}" y2="${endY}" stroke="var(--chart-proj)" stroke-width="2.2" stroke-dasharray="5 4" />
        <circle cx="${endX}" cy="${endY}" r="3.8" fill="var(--chart-proj)" />
      `;
    }

    // Invisible hover strips for every day 1..31
    let hoverHtml = '';
    const sliceW = plotW / 31;
    pacing.days.forEach((d) => {
      const cx = xDay(d.day);
      hoverHtml += `<rect x="${cx - sliceW / 2}" y="${pad.top}" width="${sliceW}" height="${plotH}" fill="transparent" class="pacing-hover-strip" data-day="${d.day}" style="cursor:crosshair;" />`;
    });

    const lastPt = curPts[curPts.length - 1];

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik Pacing Harian Tanggal 1 sampai 31">
        <defs>
          <linearGradient id="pacingAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--chart-current)" stop-opacity="0.22" />
            <stop offset="100%" stop-color="var(--chart-current)" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridHtml}
        ${prevPath ? `<path d="${prevPath}" fill="none" stroke="var(--chart-prev)" stroke-width="2" stroke-dasharray="4 4" />` : ''}
        ${areaPath ? `<path d="${areaPath}" fill="url(#pacingAreaGrad)" />` : ''}
        ${curPath ? `<path d="${curPath}" fill="none" stroke="var(--chart-current)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />` : ''}
        ${projHtml}
        ${lastPt ? `<circle cx="${lastPt.x}" cy="${lastPt.y}" r="4.5" fill="var(--bg-surface)" stroke="var(--chart-current)" stroke-width="2.6" />` : ''}
        ${hoverHtml}
      </svg>
    `;

    container.querySelectorAll('.pacing-hover-strip').forEach((el) => {
      const dayNum = Number(el.dataset.day);
      const d = pacing.days[dayNum - 1];
      if (!d) return;
      el.addEventListener('mousemove', (evt) => {
        const curV = isCum ? d.curCum : d.curDaily;
        const prevV = isCum ? d.prevCum : d.prevDaily;
        const gap = curV !== null && prevV !== null ? curV - prevV : null;
        const gapColor = gap === null ? '#cbd5e1' : gap >= 0 ? '#34d399' : '#f87171';

        showTooltip(
          evt,
          `
          <div class="tooltip-title">Tanggal ${d.day} (${isCum ? 'Kumulatif' : 'Harian'})</div>
          <div class="tooltip-row"><span>${U.escapeHtml(activeLabel)}:</span><span>${curV !== null ? U.formatIDR(curV) : 'Belum berjalan'}</span></div>
          <div class="tooltip-row"><span>${U.escapeHtml(prevLabel)}:</span><span>${prevV !== null ? U.formatIDR(prevV) : '—'}</span></div>
          ${gap !== null ? `<div class="tooltip-row"><span>Selisih Pacing:</span><span style="color:${gapColor}">${U.formatSignedDelta(gap, 'currency')}</span></div>` : ''}
          `
        );
      });
      el.addEventListener('mouseleave', hideTooltip);
    });
  }

  /* 3. Variance Driver Tornado / Diverging Bars */
  function renderVarianceDriverList(container, drivers) {
    const U = PantauMoM.Utils;
    if (!container) return;

    if (!drivers || !drivers.combined || drivers.combined.length === 0) {
      container.innerHTML = '<div class="empty-state"><strong>Belum ada selisih kontributor</strong>Perlu data pada dua bulan pembanding untuk memetakan penggerak perubahan.</div>';
      return;
    }

    const maxAbs = Math.max(...drivers.combined.map((r) => Math.abs(r.deltaRevenue)), 1);

    const rowsHtml = drivers.combined
      .map((r) => {
        const isPos = r.deltaRevenue >= 0;
        const pctWidth = Math.min(48, Math.max(3, (Math.abs(r.deltaRevenue) / maxAbs) * 48));
        const momTxt = r.momPct !== null ? U.formatPercent(r.momPct, 1, true) : 'Baru';

        return `
          <div class="driver-row" title="${U.escapeHtml(r.name)}: ${U.formatIDR(r.prevRevenue)} → ${U.formatIDR(r.curRevenue)} (${momTxt})">
            <div class="driver-name">${U.escapeHtml(r.name)}</div>
            <div class="driver-bar-track">
              <div class="driver-center-line"></div>
              <div class="driver-bar-fill ${isPos ? 'pos' : 'neg'}" style="width:${pctWidth.toFixed(1)}%;"></div>
            </div>
            <div class="driver-delta ${isPos ? 'text-pos' : 'text-neg'}">
              ${U.formatSignedDelta(r.deltaRevenue, 'currency')}
            </div>
          </div>
        `;
      })
      .join('');

    container.innerHTML = `<div class="driver-list">${rowsHtml}</div>`;
  }

  PantauMoM.Charts = {
    renderMonthlyTrendChart,
    renderDailyPacingChart,
    renderVarianceDriverList
  };
})(window);
