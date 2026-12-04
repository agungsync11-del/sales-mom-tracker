# PantauMoM — Tracker Penjualan & Analisis Month-over-Month (MoM) Gratis

**PantauMoM** adalah aplikasi web gratis berbasis **HTML, CSS, dan JavaScript murni** (*zero framework, zero backend*) yang dirancang **offline-first** menggunakan `localStorage` dan Service Worker untuk memantau performa penjualan dengan perbandingan **Month-over-Month (MoM)** secara mendalam.

## Fitur Utama

1. **KPI Inti MoM Detail**
   - **Omzet (Revenue)**, **Profit (Laba)**, **Margin (%) dalam percentage points (pp)**, **Jumlah Order**, dan **AOV (Average Order Value)**.
   - Pilihan bulan aktif vs bulan pembanding otomatis/manual + mode **Setara MTD (Apple-to-Apple)** agar bulan berjalan bisa dibandingkan secara adil pada rentang tanggal yang sama.
2. **Grafik Tren Bulanan + MoM %**
   - Grafik kombinasi interaktif (batang nilai bulanan + garis overlay MoM %) dengan pilihan metrik Omzet, Profit, Order, atau AOV.
   - Klik batang bulan mana saja untuk memindahkan fokus analisis.
3. **Pacing Harian Tanggal 1–31**
   - Perbandingan kurva kumulatif maupun harian (tanggal 1–31) antara bulan aktif dan bulan pembanding.
   - Dilengkapi rata-rata harian, hari puncak penjualan, dan **proyeksi akhir bulan (End-of-Month Run-Rate)** saat bulan masih berjalan.
4. **Variance Driver MoM**
   - **Price-Volume Decomposition**: memecah selisih omzet MoM secara presisi menjadi *Efek Volume Order* dan *Efek Nilai/AOV*.
   - Grafik diverging kontributor naik & turun terbesar berdasarkan Produk, Kategori, atau Channel.
5. **Breakdown Multi-Dimensi**
   - Analisis MoM sortable per **Produk**, **Kategori**, **Channel**, **Mingguan (Minggu 1–5)**, **PIC Sales**, hingga **Custom Field**.
6. **Insight Otomatis**
   - Engine analitik berbasis aturan yang menyoroti penggerak pertumbuhan, tekanan/ekspansi margin, risiko konsentrasi kanal, dan proyeksi run-rate dalam Bahasa Indonesia.
7. **Feature Studio (Custom Fields & Rumus KPI Kustom)**
   - Tambahkan field transaksi kustom (Rupiah, Angka, Teks, Dropdown, Checkbox).
   - Buat rumus KPI kustom menggunakan parser matematika aman (*tanpa `eval()`*) dengan variabel bawaan (`revenue`, `profit`, `margin`, `orders`, `aov`, `discount`, dll.) serta agregasi custom field seperti `sum(biaya_iklan)` dan `avg(...)`.
8. **Arsitektur Plugin (`PantauPluginAPI`) + Plugin Komisi Sales**
   - Sistem ekstensi modular dengan hooks `onInit`, `getKpiCards`, `getInsights`, `renderPanel`, dan `onExport`.
   - Sudah termasuk plugin bawaan **Komisi Sales & Bonus MoM** (`plugins/sales-commission.js`) dengan skema Flat / Tiered Progresif, bonus akselerator pertumbuhan MoM, leaderboard tim sales, dan ekspor CSV rekap komisi.
9. **Offline-First & Ekspor/Impor CSV & JSON**
   - Semua data tersimpan lokal di browser (`localStorage`), lengkap dengan backup/restore JSON workspace penuh, ekspor/impor CSV (mendukung Excel Indonesia), dan template CSV.

## Struktur Proyek

```text
sales-mom-tracker/
├── index.html                  # Struktur utama aplikasi
├── manifest.json               # Web App Manifest (PWA)
├── sw.js                       # Service Worker untuk caching offline
├── css/
│   └── styles.css              # Design system & tema Terang/Gelap
├── js/
│   ├── utils.js                # Format IDR/persen/pp, tanggal, parser CSV
│   ├── formula-engine.js       # Safe recursive-descent math parser
│   ├── storage.js              # Abstraksi localStorage, I/O CSV/JSON, seed demo
│   ├── analytics.js            # Engine MoM, pacing, variance driver, auto-insights
│   ├── charts.js               # Grafik SVG interaktif tanpa dependensi eksternal
│   ├── plugin-system.js        # Registry & API arsitektur plugin
│   └── app.js                  # Controller UI & state aplikasi
└── plugins/
    └── sales-commission.js     # Contoh plugin bawaan: Komisi Sales & Bonus MoM
```

## Cara Menjalankan Lokal

Tidak perlu instalasi atau build tools. Anda dapat langsung:
1. Membuka file `index.html` langsung di browser, **atau**
2. Menjalankan server statis sederhana:
   ```bash
   python3 -m http.server 8080
   ```
   Lalu buka `http://localhost:8080`.

## Membuat Plugin Kustom

Gunakan `PantauMoM.Plugins.register()` melalui file JS terpisah atau langsung lewat tombol **+ Muat Plugin JS Kustom** di menu **Plugin & Komisi**:

```js
PantauMoM.Plugins.register({
  id: 'target-bulanan-mini',
  name: 'Target Omzet Bulanan',
  version: '1.0.0',
  author: 'Tim Anda',
  description: 'Memantau pencapaian omzet terhadap target bulanan.',
  defaultConfig: { targetRevenue: 50000000 },
  getKpiCards(ctx, cfg) {
    const pct = cfg.targetRevenue > 0 ? (ctx.current.revenue / cfg.targetRevenue) * 100 : 0;
    const prevPct = cfg.targetRevenue > 0 ? (ctx.previous.revenue / cfg.targetRevenue) * 100 : 0;
    return [{
      id: 'target_achievement',
      label: 'Pencapaian Target',
      value: pct,
      prevValue: prevPct,
      format: 'percent',
      isPP: true,
      goodDirection: 'higher'
    }];
  }
});
```

## Lisensi

Gratis untuk penggunaan pribadi maupun bisnis (MIT License).
