/* ==========================================================================
   PantauMoM — Offline-First Storage Layer (localStorage + JSON/CSV I/O + Seed)
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});
  const STORAGE_KEY = 'pantaumom_workspace_v1';

  function createDefaultState() {
    return {
      schemaVersion: 1,
      settings: {
        theme: 'light',
        businessName: 'PantauMoM',
        currency: 'IDR',
        appleToApple: false,
        activeMonth: '',
        compareMonth: 'auto'
      },
      customFields: [
        {
          id: 'cf_biaya_iklan',
          key: 'biaya_iklan',
          label: 'Biaya Iklan (Rp)',
          type: 'currency',
          options: [],
          defaultValue: 0,
          required: false,
          enabled: true
        },
        {
          id: 'cf_kota',
          key: 'kota_tujuan',
          label: 'Wilayah / Kota',
          type: 'select',
          options: ['Jabodetabek', 'Bandung', 'Surabaya', 'Semarang', 'Medan', 'Lainnya'],
          defaultValue: 'Jabodetabek',
          required: false,
          enabled: true
        }
      ],
      customKpis: [
        {
          id: 'ckpi_roas',
          name: 'ROAS Iklan',
          formula: 'revenue / sum(biaya_iklan)',
          format: 'decimal',
          goodDirection: 'higher',
          description: 'Omzet dibagi total biaya iklan periode aktif',
          enabled: true
        },
        {
          id: 'ckpi_net_after_ads',
          name: 'Laba Setelah Iklan',
          formula: 'profit - sum(biaya_iklan)',
          format: 'currency',
          goodDirection: 'higher',
          description: 'Profit kotor dikurangi total biaya iklan',
          enabled: true
        },
        {
          id: 'ckpi_disc_ratio',
          name: 'Rasio Diskon',
          formula: 'discount / grossRevenue * 100',
          format: 'percent',
          goodDirection: 'lower',
          description: 'Persentase diskon terhadap omzet kotor',
          enabled: true
        }
      ],
      plugins: {
        enabled: {
          'sales-commission': true
        },
        configs: {},
        customScripts: []
      },
      transactions: []
    };
  }

  /* Deterministic pseudo-random generator so sample data is rich & consistent */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generateSampleTransactions() {
    const U = PantauMoM.Utils;
    const rng = mulberry32(20261203);

    const products = [
      { name: 'Kopi Arabika Gayo 500g', category: 'Kopi Biji', price: 145000, cost: 78000 },
      { name: 'Espresso House Blend 1kg', category: 'Kopi Biji', price: 220000, cost: 118000 },
      { name: 'Kopi Susu Botol 1L', category: 'Minuman Siap Saji', price: 89000, cost: 42000 },
      { name: 'Cold Brew Concentrate 500ml', category: 'Minuman Siap Saji', price: 115000, cost: 52000 },
      { name: 'Matcha Ceremonial Tin 100g', category: 'Teh & Matcha', price: 185000, cost: 102000 },
      { name: 'Hojicha Roasted Powder 200g', category: 'Teh & Matcha', price: 135000, cost: 72000 },
      { name: 'V60 Glass Dripper Set', category: 'Peralatan Seduh', price: 295000, cost: 175000 },
      { name: 'Timbangan Kopi Digital Timer', category: 'Peralatan Seduh', price: 265000, cost: 152000 },
      { name: 'Grinder Manual Burr Baja', category: 'Peralatan Seduh', price: 420000, cost: 245000 },
      { name: 'Bundling Starter Seduh Rumahan', category: 'Paket Bundling', price: 540000, cost: 310000 }
    ];

    const channels = [
      { name: 'Shopee', weight: 0.30, adRate: 0.085, discRate: 0.06 },
      { name: 'Tokopedia', weight: 0.24, adRate: 0.065, discRate: 0.045 },
      { name: 'TikTok Shop', weight: 0.20, adRate: 0.10, discRate: 0.075 },
      { name: 'Website Langsung', weight: 0.14, adRate: 0.04, discRate: 0.03 },
      { name: 'Offline / B2B', weight: 0.12, adRate: 0.01, discRate: 0.02 }
    ];

    const salesReps = ['Raka Pratama', 'Dina Kusuma', 'Budi Santoso', 'Nadia Putri'];
    const regions = ['Jabodetabek', 'Bandung', 'Surabaya', 'Semarang', 'Medan', 'Lainnya'];

    // Anchor sample timeline relative to today so user immediately sees relevant months
    const now = new Date();
    const baseYear = now.getFullYear();
    const baseMonth = now.getMonth(); // 0-indexed
    const todayDay = now.getDate();

    // Generate 7 months ending at current month (or previous full month + current MTD)
    const months = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(baseYear, baseMonth - offset, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        key,
        year: d.getFullYear(),
        monthIdx: d.getMonth(),
        daysInMonth: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(),
        isCurrentCalendarMonth: offset === 0,
        offsetFromLatest: offset
      });
    }

    // Monthly volume multipliers showing realistic growth, a dip, and strong rebound
    const monthVolumeFactors = [0.78, 0.85, 0.94, 0.89, 1.02, 1.18, 1.24];

    const txs = [];
    let seq = 1;

    months.forEach((mInfo, mIdx) => {
      // If current calendar month has fewer than 8 days elapsed, still populate up to todayDay
      // and default activeMonth will pick the latest full month if todayDay < 6
      const maxDay = mInfo.isCurrentCalendarMonth ? Math.max(1, todayDay) : mInfo.daysInMonth;
      const baseOrdersPerMonth = Math.round(36 * monthVolumeFactors[mIdx]);
      const scaledOrders = mInfo.isCurrentCalendarMonth
        ? Math.max(6, Math.round((baseOrdersPerMonth * maxDay) / mInfo.daysInMonth))
        : baseOrdersPerMonth;

      for (let i = 0; i < scaledOrders; i++) {
        const day = Math.min(maxDay, Math.max(1, Math.floor(rng() * maxDay) + 1));
        const dateStr = `${mInfo.key}-${String(day).padStart(2, '0')}`;

        // Slight channel mix shift in recent months (TikTok Shop & Website growing)
        let rCh = rng();
        let chosenCh = channels[0];
        let acc = 0;
        for (const ch of channels) {
          let w = ch.weight;
          if (mIdx >= 4 && ch.name === 'TikTok Shop') w += 0.05;
          if (mIdx >= 5 && ch.name === 'Website Langsung') w += 0.03;
          if (mIdx >= 5 && ch.name === 'Tokopedia') w -= 0.04;
          acc += w;
          if (rCh <= acc) {
            chosenCh = ch;
            break;
          }
        }

        // Product selection with Bundling & Kopi Biji boost in latest months
        let prodIdx = Math.floor(rng() * products.length);
        if (mIdx >= 5 && rng() < 0.22) {
          prodIdx = rng() < 0.5 ? 9 : 0; // Bundling or Arabika Gayo surge
        }
        const prod = products[prodIdx];

        const qty = chosenCh.name === 'Offline / B2B'
          ? Math.floor(rng() * 5) + 2
          : Math.floor(rng() * 3) + 1;

        const grossRevenue = prod.price * qty;
        const discountPct = rng() < 0.55 ? chosenCh.discRate * (0.5 + rng()) : 0;
        const discount = Math.round((grossRevenue * discountPct) / 1000) * 1000;
        const revenue = Math.max(0, grossRevenue - discount);
        const cost = prod.cost * qty;

        // Sales rep distribution (Dina & Raka slightly stronger recently)
        let repIdx = Math.floor(rng() * salesReps.length);
        if (mIdx >= 5 && rng() < 0.3) repIdx = rng() < 0.55 ? 0 : 1;
        const salesRep = salesReps[repIdx];

        const adSpend = Math.round((revenue * chosenCh.adRate * (0.65 + rng() * 0.7)) / 500) * 500;
        const region = regions[Math.floor(rng() * regions.length)];

        txs.push({
          id: `tx_demo_${String(seq++).padStart(4, '0')}`,
          date: dateStr,
          product: prod.name,
          category: prod.category,
          channel: chosenCh.name,
          qty,
          unitPrice: prod.price,
          discount,
          revenue,
          cost,
          salesRep,
          notes: '',
          customFields: {
            biaya_iklan: adSpend,
            kota_tujuan: region
          }
        });
      }
    });

    // Sort newest first
    txs.sort((a, b) => b.date.localeCompare(a.date));

    // Pick default active month: if current month has >= 7 days, use it; else use previous full month so MoM charts look complete
    const latestFullMonth = todayDay >= 7 ? months[months.length - 1].key : months[months.length - 2].key;

    return { transactions: txs, recommendedMonth: latestFullMonth };
  }

  function normalizeTransaction(raw, customFields = []) {
    const U = PantauMoM.Utils;
    const qty = Math.max(1, Math.round(U.toNumber(raw.qty, 1)));
    const discount = Math.max(0, U.toNumber(raw.discount, 0));
    let unitPrice = U.toNumber(raw.unitPrice, 0);
    let revenue = U.toNumber(raw.revenue, 0);

    if (revenue === 0 && unitPrice > 0) {
      revenue = Math.max(0, unitPrice * qty - discount);
    } else if (unitPrice === 0 && revenue > 0) {
      unitPrice = Math.round((revenue + discount) / qty);
    }

    const cost = Math.max(0, U.toNumber(raw.cost, 0));
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(raw.date || ''))
      ? String(raw.date).slice(0, 10)
      : U.getTodayISO();

    const cfObj = {};
    const srcCf = raw.customFields && typeof raw.customFields === 'object' ? raw.customFields : {};
    for (const field of customFields) {
      let val = srcCf[field.key];
      if (val === undefined || val === null || val === '') {
        val = field.defaultValue !== undefined ? field.defaultValue : '';
      }
      if (field.type === 'number' || field.type === 'currency') {
        cfObj[field.key] = U.toNumber(val, 0);
      } else if (field.type === 'checkbox') {
        cfObj[field.key] = val === true || val === 'true' || val === '1' || val === 'Ya';
      } else {
        cfObj[field.key] = String(val);
      }
    }

    return {
      id: raw.id || U.uid('tx'),
      date,
      product: String(raw.product || 'Produk Tanpa Nama').trim(),
      category: String(raw.category || 'Umum').trim(),
      channel: String(raw.channel || 'Langsung').trim(),
      qty,
      unitPrice,
      discount,
      revenue,
      cost,
      salesRep: String(raw.salesRep || 'Tanpa PIC').trim(),
      notes: String(raw.notes || '').trim(),
      customFields: cfObj
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const defaults = createDefaultState();
        const merged = {
          ...defaults,
          ...parsed,
          settings: { ...defaults.settings, ...(parsed.settings || {}) },
          plugins: {
            enabled: { ...defaults.plugins.enabled, ...(parsed.plugins?.enabled || {}) },
            configs: { ...(parsed.plugins?.configs || {}) },
            customScripts: Array.isArray(parsed.plugins?.customScripts) ? parsed.plugins.customScripts : []
          },
          customFields: Array.isArray(parsed.customFields) ? parsed.customFields : defaults.customFields,
          customKpis: Array.isArray(parsed.customKpis) ? parsed.customKpis : defaults.customKpis,
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : []
        };
        return merged;
      }
    } catch (e) {
      console.warn('Gagal memuat state dari localStorage:', e);
    }

    // First-time visit: seed with rich demo data
    const state = createDefaultState();
    const seeded = generateSampleTransactions();
    state.transactions = seeded.transactions;
    state.settings.activeMonth = seeded.recommendedMonth;
    saveState(state);
    return state;
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error('Gagal menyimpan ke localStorage:', e);
      return false;
    }
  }

  function getStorageUsageKB() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY) || '';
      return (new Blob([raw]).size / 1024).toFixed(1);
    } catch {
      return '0.0';
    }
  }

  /* Export & Import */
  function exportTransactionsCSV(state, filterMonth = '') {
    const U = PantauMoM.Utils;
    const cfList = state.customFields || [];
    const txs = filterMonth
      ? state.transactions.filter((t) => U.getMonthKey(t.date) === filterMonth)
      : state.transactions;

    const headers = [
      'id', 'tanggal', 'produk', 'kategori', 'channel', 'qty',
      'harga_satuan', 'diskon', 'omzet', 'hpp', 'profit', 'sales_rep', 'catatan',
      ...cfList.map((f) => `cf_${f.key}`)
    ];

    const rows = txs.map((t) => [
      t.id,
      t.date,
      t.product,
      t.category,
      t.channel,
      t.qty,
      t.unitPrice,
      t.discount,
      t.revenue,
      t.cost,
      t.revenue - t.cost,
      t.salesRep,
      t.notes,
      ...cfList.map((f) => (t.customFields && t.customFields[f.key] !== undefined ? t.customFields[f.key] : ''))
    ]);

    const csv = U.toCSV(headers, rows);
    const suffix = filterMonth ? `_${filterMonth}` : '_semua';
    U.downloadFile(`pantaumom_transaksi${suffix}.csv`, csv, 'text/csv;charset=utf-8;');
    return txs.length;
  }

  function exportWorkspaceJSON(state, pluginExportData = {}) {
    const U = PantauMoM.Utils;
    const payload = {
      app: 'PantauMoM',
      exportedAt: new Date().toISOString(),
      schemaVersion: state.schemaVersion,
      settings: state.settings,
      customFields: state.customFields,
      customKpis: state.customKpis,
      plugins: state.plugins,
      pluginExports: pluginExportData,
      transactions: state.transactions
    };
    const json = JSON.stringify(payload, null, 2);
    U.downloadFile(`pantaumom_backup_${U.getTodayISO()}.json`, json, 'application/json;charset=utf-8;');
  }

  function parseImportedCSV(csvText, customFields = []) {
    const U = PantauMoM.Utils;
    const { headers, rows } = U.parseCSV(csvText);
    if (!rows.length) {
      throw new Error('File CSV kosong atau tidak memiliki baris data.');
    }

    // Flexible header matcher (Indonesian & English)
    const findCol = (aliases) => {
      const lowerHeaders = headers.map((h) => h.toLowerCase().trim());
      for (const alias of aliases) {
        const idx = lowerHeaders.indexOf(alias);
        if (idx !== -1) return headers[idx];
      }
      return null;
    };

    const colMap = {
      date: findCol(['tanggal', 'date', 'tgl', 'order_date', 'waktu']),
      product: findCol(['produk', 'product', 'nama_produk', 'item', 'sku']),
      category: findCol(['kategori', 'category', 'kat']),
      channel: findCol(['channel', 'kanal', 'marketplace', 'sumber', 'platform']),
      qty: findCol(['qty', 'jumlah', 'quantity', 'unit']),
      unitPrice: findCol(['harga_satuan', 'unit_price', 'harga', 'price']),
      discount: findCol(['diskon', 'discount', 'potongan']),
      revenue: findCol(['omzet', 'revenue', 'total', 'penjualan', 'sales', 'amount']),
      cost: findCol(['hpp', 'cost', 'modal', 'cogs', 'biaya']),
      salesRep: findCol(['sales_rep', 'sales', 'pic', 'tim_sales', 'rep', 'agen']),
      notes: findCol(['catatan', 'notes', 'note', 'keterangan'])
    };

    if (!colMap.date && !colMap.revenue && !colMap.product) {
      throw new Error('Header CSV tidak dikenali. Pastikan minimal ada kolom seperti tanggal, produk, omzet.');
    }

    const imported = [];
    for (const r of rows) {
      let rawDate = colMap.date ? String(r[colMap.date] || '').trim() : U.getTodayISO();
      // Support DD/MM/YYYY or DD-MM-YYYY
      const dmyMatch = rawDate.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
      if (dmyMatch) {
        rawDate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
      }

      const cfData = {};
      for (const field of customFields) {
        const hMatch = findCol([`cf_${field.key}`, field.key, field.label.toLowerCase()]);
        if (hMatch && r[hMatch] !== undefined) {
          cfData[field.key] = r[hMatch];
        }
      }

      imported.push(
        normalizeTransaction(
          {
            date: rawDate,
            product: colMap.product ? r[colMap.product] : 'Produk Impor',
            category: colMap.category ? r[colMap.category] : 'Umum',
            channel: colMap.channel ? r[colMap.channel] : 'Langsung',
            qty: colMap.qty ? r[colMap.qty] : 1,
            unitPrice: colMap.unitPrice ? r[colMap.unitPrice] : 0,
            discount: colMap.discount ? r[colMap.discount] : 0,
            revenue: colMap.revenue ? r[colMap.revenue] : 0,
            cost: colMap.cost ? r[colMap.cost] : 0,
            salesRep: colMap.salesRep ? r[colMap.salesRep] : 'Tanpa PIC',
            notes: colMap.notes ? r[colMap.notes] : '',
            customFields: cfData
          },
          customFields
        )
      );
    }

    return imported;
  }

  function parseImportedJSON(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Format JSON tidak valid.');
    }
    const defaults = createDefaultState();
    const customFields = Array.isArray(parsed.customFields) ? parsed.customFields : defaults.customFields;
    const txs = Array.isArray(parsed.transactions)
      ? parsed.transactions.map((t) => normalizeTransaction(t, customFields))
      : Array.isArray(parsed)
        ? parsed.map((t) => normalizeTransaction(t, defaults.customFields))
        : null;

    if (!txs) {
      throw new Error('File JSON tidak mengandung array "transactions".');
    }

    return {
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      customFields,
      customKpis: Array.isArray(parsed.customKpis) ? parsed.customKpis : defaults.customKpis,
      plugins: parsed.plugins ? { ...defaults.plugins, ...parsed.plugins } : defaults.plugins,
      transactions: txs
    };
  }

  PantauMoM.Storage = {
    STORAGE_KEY,
    createDefaultState,
    generateSampleTransactions,
    normalizeTransaction,
    loadState,
    saveState,
    getStorageUsageKB,
    exportTransactionsCSV,
    exportWorkspaceJSON,
    parseImportedCSV,
    parseImportedJSON
  };
})(window);
