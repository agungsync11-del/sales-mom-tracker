/* ==========================================================================
   PantauMoM — Utility Functions (Formatting, Dates, CSV, Sanitization)
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});

  const MONTHS_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const MONTHS_SHORT_ID = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
  ];

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toNumber(val, fallback = 0) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const cleaned = val
        .replace(/Rp\.?/gi, '')
        .replace(/\s+/g, '')
        .replace(/\.(?=\d{3}(\D|$))/g, '')
        .replace(',', '.');
      const parsed = parseFloat(cleaned);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    return fallback;
  }

  function formatIDR(amount, compact = false) {
    const num = Number.isFinite(amount) ? amount : 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);

    if (compact) {
      if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toFixed(2).replace('.', ',')} M`;
      if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toFixed(1).replace('.', ',')} jt`;
      if (abs >= 1e3) return `${sign}Rp ${(abs / 1e3).toFixed(0)} rb`;
      return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
    }

    return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
  }

  function formatNumber(val, decimals = 0) {
    const num = Number.isFinite(val) ? val : 0;
    return num.toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatPercent(val, decimals = 1, withSign = false) {
    if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
    const sign = withSign && val > 0 ? '+' : '';
    return `${sign}${val.toFixed(decimals).replace('.', ',')}%`;
  }

  function formatPP(val, decimals = 1) {
    if (val === null || val === undefined || !Number.isFinite(val)) return 'N/A';
    const sign = val > 0 ? '+' : '';
    return `${sign}${val.toFixed(decimals).replace('.', ',')} pp`;
  }

  function formatByType(val, formatType) {
    if (val === null || val === undefined || !Number.isFinite(val)) return '—';
    switch (formatType) {
      case 'currency': return formatIDR(val, false);
      case 'currency_compact': return formatIDR(val, true);
      case 'percent': return formatPercent(val, 1, false);
      case 'decimal': return formatNumber(val, 2);
      case 'number':
      default:
        return formatNumber(val, 0);
    }
  }

  function formatSignedDelta(delta, formatType) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) return '—';
    const sign = delta > 0 ? '+' : '';
    if (formatType === 'currency') {
      return `${delta > 0 ? '+' : ''}${formatIDR(delta, Math.abs(delta) >= 1e7)}`;
    }
    if (formatType === 'percent') {
      return formatPP(delta, 1);
    }
    if (formatType === 'decimal') {
      return `${sign}${formatNumber(delta, 2)}`;
    }
    return `${sign}${formatNumber(delta, 0)}`;
  }

  function calcMoM(current, previous) {
    const cur = Number.isFinite(current) ? current : 0;
    const prev = Number.isFinite(previous) ? previous : 0;
    const delta = cur - prev;
    if (prev === 0) {
      if (cur === 0) return { delta: 0, pct: 0, status: 'flat' };
      return { delta, pct: null, status: cur > 0 ? 'up' : 'down' };
    }
    const pct = (delta / Math.abs(prev)) * 100;
    const status = Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down';
    return { delta, pct, status };
  }

  function getMonthKey(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return '';
    return dateStr.slice(0, 7); // YYYY-MM
  }

  function getDayOfMonth(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return 1;
    const day = parseInt(dateStr.slice(8, 10), 10);
    return Number.isFinite(day) ? Math.min(31, Math.max(1, day)) : 1;
  }

  function getDaysInMonth(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    if (!y || !m) return 30;
    return new Date(y, m, 0).getDate();
  }

  function getPrevMonthKey(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    if (!y || !m) return '';
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatMonthLabel(monthKey, short = false) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '—';
    const [y, m] = monthKey.split('-').map(Number);
    const arr = short ? MONTHS_SHORT_ID : MONTHS_ID;
    return `${arr[m - 1] || m} ${y}`;
  }

  function formatDateID(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr || '—';
    const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
    return `${String(d).padStart(2, '0')} ${MONTHS_SHORT_ID[m - 1]} ${y}`;
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function slugifyKey(label) {
    return String(label || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `field_${Date.now().toString(36)}`;
  }

  /* CSV Utilities (RFC-4180 compliant + semicolon auto-detect) */
  function escapeCsvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r;]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function toCSV(headers, rows) {
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of rows) {
      lines.push(row.map(escapeCsvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n'); // UTF-8 BOM for Excel Indonesia
  }

  function parseCSV(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return { headers: [], rows: [] };

    // Auto-detect delimiter from first line (comma vs semicolon)
    const firstLine = clean.split(/\r?\n/)[0] || '';
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const delimiter = semiCount > commaCount ? ';' : ',';

    const records = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          row.push(cell.trim());
          cell = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(cell.trim());
          records.push(row);
          row = [];
          cell = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(cell.trim());
          records.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cell.trim());
    if (row.some((v) => v !== '')) {
      records.push(row);
    }

    if (records.length === 0) return { headers: [], rows: [] };
    const headers = records[0];
    const rows = records.slice(1).map((r) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = r[idx] !== undefined ? r[idx] : '';
      });
      return obj;
    });

    return { headers, rows };
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderDeltaPill(mom, options = {}) {
    const { isPP = false, invertGood = false } = options;
    let dirClass = mom.status;
    if (invertGood) {
      if (dirClass === 'up') dirClass = 'down';
      else if (dirClass === 'down') dirClass = 'up';
    }
    const arrow = mom.status === 'up' ? '▲' : mom.status === 'down' ? '▼' : '•';
    const text = isPP
      ? formatPP(mom.delta, 1)
      : mom.pct === null
        ? (mom.delta > 0 ? 'Baru' : '—')
        : formatPercent(mom.pct, 1, true);

    return `<span class="delta-pill ${dirClass}">${arrow} ${escapeHtml(text)}</span>`;
  }

  PantauMoM.Utils = {
    MONTHS_ID,
    MONTHS_SHORT_ID,
    uid,
    escapeHtml,
    toNumber,
    formatIDR,
    formatNumber,
    formatPercent,
    formatPP,
    formatByType,
    formatSignedDelta,
    calcMoM,
    getMonthKey,
    getDayOfMonth,
    getDaysInMonth,
    getPrevMonthKey,
    formatMonthLabel,
    formatDateID,
    getTodayISO,
    slugifyKey,
    toCSV,
    parseCSV,
    downloadFile,
    renderDeltaPill
  };
})(window);
