/* ==========================================================================
   PantauMoM — Safe Formula Engine (Zero eval(), Recursive-Descent Parser)
   Mendukung operasi aritmatika, tanda kurung, variabel KPI, & agregasi Custom Field
   ========================================================================== */

(function (global) {
  'use strict';

  const PantauMoM = (global.PantauMoM = global.PantauMoM || {});

  const BUILTIN_VARIABLES = [
    { key: 'revenue', label: 'Omzet Bersih (Rp)' },
    { key: 'grossRevenue', label: 'Omzet Kotor sebelum Diskon' },
    { key: 'cost', label: 'Total HPP / Modal' },
    { key: 'discount', label: 'Total Diskon' },
    { key: 'profit', label: 'Profit (Omzet - HPP)' },
    { key: 'margin', label: 'Margin (%)' },
    { key: 'orders', label: 'Jumlah Order / Transaksi' },
    { key: 'qty', label: 'Total Unit Terjual' },
    { key: 'aov', label: 'Average Order Value (AOV)' },
    { key: 'avgQtyPerOrder', label: 'Rata-rata Unit per Order' }
  ];

  const FORMULA_PRESETS = [
    {
      name: 'Rasio Diskon (%)',
      formula: 'discount / grossRevenue * 100',
      format: 'percent',
      goodDirection: 'lower',
      description: 'Persentase potongan harga dibanding omzet kotor.'
    },
    {
      name: 'Profit per Order',
      formula: 'profit / orders',
      format: 'currency',
      goodDirection: 'higher',
      description: 'Rata-rata laba bersih yang dihasilkan tiap transaksi.'
    },
    {
      name: 'Unit per Transaksi (UPT)',
      formula: 'qty / orders',
      format: 'decimal',
      goodDirection: 'higher',
      description: 'Rata-rata jumlah item yang dibeli dalam satu order.'
    },
    {
      name: 'ROAS (Return on Ad Spend)',
      formula: 'revenue / sum(biaya_iklan)',
      format: 'decimal',
      goodDirection: 'higher',
      description: 'Rasio omzet terhadap total biaya iklan (custom field biaya_iklan).'
    },
    {
      name: 'Laba Setelah Iklan',
      formula: 'profit - sum(biaya_iklan)',
      format: 'currency',
      goodDirection: 'higher',
      description: 'Profit dikurangi total biaya iklan pada periode aktif.'
    },
    {
      name: 'Margin Setelah Iklan (%)',
      formula: '(profit - sum(biaya_iklan)) / revenue * 100',
      format: 'percent',
      goodDirection: 'higher',
      description: 'Persentase laba bersih setelah memperhitungkan biaya iklan.'
    }
  ];

  function tokenize(expr) {
    const tokens = [];
    let i = 0;
    const len = expr.length;

    while (i < len) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let numStr = '';
        let dots = 0;
        while (i < len && /[0-9.]/.test(expr[i])) {
          if (expr[i] === '.') dots++;
          if (dots > 1) throw new Error('Format angka tidak valid.');
          numStr += expr[i++];
        }
        const val = parseFloat(numStr);
        if (!Number.isFinite(val)) throw new Error(`Angka tidak valid: ${numStr}`);
        tokens.push({ type: 'NUMBER', value: val });
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let id = '';
        while (i < len && /[a-zA-Z0-9_]/.test(expr[i])) {
          id += expr[i++];
        }
        tokens.push({ type: 'IDENT', value: id });
        continue;
      }
      if ('+-*/(),'.includes(ch)) {
        tokens.push({ type: 'OP', value: ch });
        i++;
        continue;
      }
      throw new Error(`Karakter tidak dikenali: "${ch}"`);
    }

    tokens.push({ type: 'EOF', value: null });
    return tokens;
  }

  function evaluate(expression, context = {}) {
    const raw = String(expression || '').trim();
    if (!raw) return { ok: false, error: 'Rumus masih kosong.' };

    try {
      const tokens = tokenize(raw);
      let pos = 0;

      const peek = () => tokens[pos];
      const consume = () => tokens[pos++];

      const metrics = context.metrics || {};
      const transactions = context.transactions || [];

      function aggregateField(fnName, fieldKey) {
        if (!fieldKey) return 0;
        let sum = 0;
        let count = 0;
        for (const tx of transactions) {
          const cf = tx.customFields || {};
          const rawVal = cf[fieldKey];
          if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
            const num = typeof rawVal === 'boolean' ? (rawVal ? 1 : 0) : Number(rawVal);
            if (Number.isFinite(num)) {
              sum += num;
              count++;
            }
          }
        }
        if (fnName === 'sum') return sum;
        if (fnName === 'avg') return count > 0 ? sum / count : 0;
        if (fnName === 'count') return count;
        return 0;
      }

      function parseExpression() {
        let left = parseTerm();
        while (peek().type === 'OP' && (peek().value === '+' || peek().value === '-')) {
          const op = consume().value;
          const right = parseTerm();
          left = op === '+' ? left + right : left - right;
        }
        return left;
      }

      function parseTerm() {
        let left = parseUnary();
        while (peek().type === 'OP' && (peek().value === '*' || peek().value === '/')) {
          const op = consume().value;
          const right = parseUnary();
          if (op === '*') {
            left = left * right;
          } else {
            left = right === 0 ? 0 : left / right;
          }
        }
        return left;
      }

      function parseUnary() {
        if (peek().type === 'OP' && peek().value === '-') {
          consume();
          return -parseUnary();
        }
        if (peek().type === 'OP' && peek().value === '+') {
          consume();
          return parseUnary();
        }
        return parsePrimary();
      }

      function parsePrimary() {
        const tok = peek();
        if (tok.type === 'NUMBER') {
          consume();
          return tok.value;
        }
        if (tok.type === 'OP' && tok.value === '(') {
          consume();
          const val = parseExpression();
          if (peek().type !== 'OP' || peek().value !== ')') {
            throw new Error('Tanda kurung tutup ")" tidak ditemukan.');
          }
          consume();
          return val;
        }
        if (tok.type === 'IDENT') {
          const ident = consume().value;
          // Function call?
          if (peek().type === 'OP' && peek().value === '(') {
            consume(); // '('
            const fnLower = ident.toLowerCase();

            // Special custom-field aggregate functions: sum(field), avg(field), count(field)
            if (fnLower === 'sum' || fnLower === 'avg' || fnLower === 'count') {
              const argTok = peek();
              if (argTok.type !== 'IDENT') {
                throw new Error(`Fungsi ${ident}() membutuhkan nama key field, contoh: ${ident}(biaya_iklan).`);
              }
              const fieldKey = consume().value;
              if (peek().type !== 'OP' || peek().value !== ')') {
                throw new Error(`Tanda kurung tutup ")" diharapkan setelah ${fieldKey}.`);
              }
              consume();
              return aggregateField(fnLower, fieldKey);
            }

            // Standard numeric math functions
            const args = [];
            if (!(peek().type === 'OP' && peek().value === ')')) {
              args.push(parseExpression());
              while (peek().type === 'OP' && peek().value === ',') {
                consume();
                args.push(parseExpression());
              }
            }
            if (peek().type !== 'OP' || peek().value !== ')') {
              throw new Error(`Tanda kurung tutup ")" tidak ditemukan untuk fungsi ${ident}().`);
            }
            consume();

            switch (fnLower) {
              case 'abs': return Math.abs(args[0] || 0);
              case 'round': return Math.round(args[0] || 0);
              case 'min': return args.length ? Math.min(...args) : 0;
              case 'max': return args.length ? Math.max(...args) : 0;
              case 'safediv': return (args[1] || 0) === 0 ? 0 : (args[0] || 0) / args[1];
              default:
                throw new Error(`Fungsi "${ident}" tidak didukung.`);
            }
          }

          // Variable lookup
          if (Object.prototype.hasOwnProperty.call(metrics, ident)) {
            return Number(metrics[ident]) || 0;
          }
          throw new Error(`Variabel "${ident}" tidak dikenal. Gunakan daftar variabel tersedia.`);
        }

        throw new Error('Ekspresi rumus tidak lengkap.');
      }

      const result = parseExpression();
      if (peek().type !== 'EOF') {
        throw new Error(`Token tidak terduga: "${peek().value}"`);
      }
      if (!Number.isFinite(result)) {
        return { ok: true, value: 0 };
      }
      return { ok: true, value: result };
    } catch (err) {
      return { ok: false, error: err.message || 'Rumus tidak valid.' };
    }
  }

  PantauMoM.FormulaEngine = {
    BUILTIN_VARIABLES,
    FORMULA_PRESETS,
    evaluate
  };
})(window);
