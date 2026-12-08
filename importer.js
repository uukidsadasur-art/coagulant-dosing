/**
 * Smart Importer & Multi-Month Parser
 * Handles arbitrary column orders, auto-header detection, and 10+ months bulk paste.
 */

(function (global) {
  'use strict';

  const IMPORT_FIELDS = [
    { key: 'skip', label: '— ข้ามคอลัมน์นี้ —' },
    { key: 'date', label: 'วันที่' },
    { key: 'issuedOldKg', label: 'ยอดเบิก (เก่า Kg)' },
    { key: 'receivedKg', label: 'ยอดรับเข้า (Kg)' },
    { key: 'rawWater', label: 'ปริมาณน้ำดิบ (m³)' },
    { key: 'jarTest', label: 'ค่า Jar test (ppm)' },
    { key: 'balanceRef', label: 'คงเหลือ (ใช้อ้างอิงยอดยกมา)' },
    { key: 'docNo', label: 'เลขที่ใบเบิก' },
    { key: 'receiverName', label: 'ผู้รับ' },
    { key: 'requesterName', label: 'ผู้เบิก' },
    { key: 'approverName', label: 'ผู้อนุมัติ' },
    { key: 'workDetail', label: 'รายละเอียดงาน' },
    { key: 'note', label: 'หมายเหตุ' }
  ];

  const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  const ENG_MONTH_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12
  };

  const THAI_SHORT_MONTH_MAP = {
    'ม.ค.': 1, 'มค': 1, 'มกราคม': 1,
    'ก.พ.': 2, 'กพ': 2, 'กุมภาพันธ์': 2,
    'มี.ค.': 3, 'มีค': 3, 'มีนาคม': 3,
    'เม.ย.': 4, 'เมย': 4, 'เมษายน': 4,
    'พ.ค.': 5, 'พค': 5, 'พฤษภาคม': 5,
    'มิ.ย.': 6, 'มิย': 6, 'มิถุนายน': 6,
    'ก.ค.': 7, 'กค': 7, 'กรกฎาคม': 7,
    'ส.ค.': 8, 'สค': 8, 'สิงหาคม': 8,
    'ก.ย.': 9, 'กย': 9, 'กันยายน': 9,
    'ต.ค.': 10, 'ตค': 10, 'ตุลาคม': 10,
    'พ.ย.': 11, 'พย': 11, 'พฤศจิกายน': 11,
    'ธ.ค.': 12, 'ธค': 12, 'ธันวาคม': 12
  };

  function parseRawGrid(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    return lines.map((line) => {
      if (line.includes('\t')) {
        return line.split('\t').map((c) => c.trim());
      }
      // Fallback CSV split
      return line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    });
  }

  function parseNum(s) {
    if (s === null || s === undefined || s === '') return 0;
    const cleaned = String(s).replace(/,/g, '').trim();
    if (cleaned.startsWith('#')) return 0; // e.g. #DIV/0!
    const v = parseFloat(cleaned);
    return isNaN(v) ? 0 : v;
  }

  function detectDateOrder(dateStrings) {
    let hasFirstGt12 = false;
    let hasSecondGt12 = false;
    const pairs = [];

    for (const raw of dateStrings) {
      if (!raw) continue;
      const m = String(raw).trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
      if (!m) continue;
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      if (a > 12) hasFirstGt12 = true;
      if (b > 12) hasSecondGt12 = true;
      pairs.push([a, b]);
    }

    if (hasSecondGt12 && !hasFirstGt12) return 'MDY';
    if (hasFirstGt12 && !hasSecondGt12) return 'DMY';

    // If all numbers <= 12, check which position increments more often (days change every row, months stay constant)
    if (pairs.length >= 2) {
      let changesA = 0;
      let changesB = 0;
      for (let i = 1; i < pairs.length; i++) {
        if (pairs[i][0] !== pairs[i - 1][0]) changesA++;
        if (pairs[i][1] !== pairs[i - 1][1]) changesB++;
      }
      if (changesB > changesA) return 'MDY';
    }

    return 'DMY';
  }

  function parseDateInfo(dateStr, dateOrder = 'DMY') {
    if (!dateStr) return null;
    const s = String(dateStr).trim();

    // 1. DD/MM/YYYY or MM/DD/YYYY
    let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (m) {
      const p1 = parseInt(m[1], 10);
      const p2 = parseInt(m[2], 10);
      let day = dateOrder === 'MDY' ? p2 : p1;
      let month = dateOrder === 'MDY' ? p1 : p2;
      let year = parseInt(m[3], 10);
      if (year < 100) year += 2000;
      if (year > 2400) year -= 543; // Buddhist Era -> CE
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return {
          key: `${year}-${String(month).padStart(2, '0')}`,
          monthName: THAI_MONTHS[month - 1],
          yearCE: year,
          yearBE: year + 543,
          month,
          day,
          formattedDMY: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
        };
      }
    }

    // 2. YYYY-MM-DD
    m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) {
      let year = parseInt(m[1], 10);
      let month = parseInt(m[2], 10);
      let day = parseInt(m[3], 10);
      if (year > 2400) year -= 543;
      if (month >= 1 && month <= 12) {
        return {
          key: `${year}-${String(month).padStart(2, '0')}`,
          monthName: THAI_MONTHS[month - 1],
          yearCE: year,
          yearBE: year + 543,
          month,
          day
        };
      }
    }

    // 3. "1 Jan 26" or "01-Oct-2026"
    m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]+)[\s\-](\d{2,4})$/);
    if (m) {
      const day = parseInt(m[1], 10);
      const mon = ENG_MONTH_MAP[m[2].toLowerCase()];
      let year = parseInt(m[3], 10);
      if (year < 100) year += 2000;
      if (mon) {
        return {
          key: `${year}-${String(mon).padStart(2, '0')}`,
          monthName: THAI_MONTHS[mon - 1],
          yearCE: year,
          yearBE: year + 543,
          month: mon,
          day
        };
      }
    }

    // 4. Thai month name e.g. "1 ต.ค. 69"
    m = s.match(/^(\d{1,2})\s+([^\s\d]+)\s+(\d{2,4})$/);
    if (m) {
      const day = parseInt(m[1], 10);
      const mon = THAI_SHORT_MONTH_MAP[m[2]];
      let year = parseInt(m[3], 10);
      if (year < 100) year += 2500;
      if (year > 2400) year -= 543;
      if (mon) {
        return {
          key: `${year}-${String(mon).padStart(2, '0')}`,
          monthName: THAI_MONTHS[mon - 1],
          yearCE: year,
          yearBE: year + 543,
          month: mon,
          day
        };
      }
    }

    return null;
  }

  function detectHeaderRow(grid) {
    if (!grid.length) return false;
    const first = grid[0].join(' ').toLowerCase();
    const headerKeywords = [
      'วันที่', 'เบิก', 'รับเข้า', 'คงเหลือ', 'น้ำดิบ', 'ปริมาณน้ำ',
      'jar', 'ppm', 'date', 'เลขที่', 'ผู้เบิก', 'หมายเหตุ'
    ];
    return headerKeywords.some((kw) => first.includes(kw));
  }

  function guessColumnMapping(grid, hasHeader) {
    const numCols = Math.max(...grid.map((r) => r.length));
    const mapping = new Array(numCols).fill('skip');
    const used = new Set();

    const assign = (colIdx, fieldKey) => {
      if (fieldKey !== 'skip' && used.has(fieldKey)) return false;
      mapping[colIdx] = fieldKey;
      if (fieldKey !== 'skip') used.add(fieldKey);
      return true;
    };

    if (hasHeader) {
      const headers = grid[0].map((h) => h.toLowerCase());
      headers.forEach((h, idx) => {
        if (!h) return;
        if (h.includes('วันที่') || h.includes('date')) assign(idx, 'date');
        else if (h.includes('เลขที่') || h.includes('doc')) assign(idx, 'docNo');
        else if (h.includes('รับเข้า') || h.includes('รับสาร')) assign(idx, 'receivedKg');
        else if (h.includes('ผู้รับ')) assign(idx, 'receiverName');
        else if ((h.includes('เบิก') && !h.includes('ผู้เบิก') && !h.includes('อนุมัติ') && !h.includes('ใหม่')) || h === 'kg') assign(idx, 'issuedOldKg');
        else if (h.includes('น้ำ') || h.includes('water') || h.includes('m3') || h.includes('ลบ.ม')) assign(idx, 'rawWater');
        else if (h.includes('jar')) assign(idx, 'jarTest');
        else if (h.includes('คงเหลือ') && !h.includes('ใหม่')) assign(idx, 'balanceRef');
        else if (h.includes('ผู้เบิก')) assign(idx, 'requesterName');
        else if (h.includes('อนุมัติ')) assign(idx, 'approverName');
        else if (h.includes('หมายเหตุ')) assign(idx, 'note');
      });
      return mapping;
    }

    // No header: inspect sample rows
    const sampleRows = grid.slice(0, 10);
    for (let c = 0; c < numCols; c++) {
      const vals = sampleRows.map((r) => r[c] || '').filter((v) => v !== '');
      if (vals.length === 0) continue;

      const dateHits = vals.filter((v) => parseDateInfo(v) !== null).length;
      if (dateHits >= vals.length * 0.5 && !used.has('date')) {
        assign(c, 'date');
        continue;
      }

      const docHits = vals.filter((v) => /^\d{2}\/\d{2}\/\d{2,4}$/.test(v) || /^\d{2}\/\d{2}\/\d{3}$/.test(v)).length;
      if (docHits >= vals.length * 0.5 && !used.has('docNo') && used.has('date')) {
        assign(c, 'docNo');
      }
    }

    // If still unmapped numeric columns, guess common Google Sheet / simple order
    const numericCols = [];
    for (let c = 0; c < numCols; c++) {
      if (mapping[c] !== 'skip') continue;
      const vals = sampleRows.map((r) => r[c] || '').filter((v) => v !== '');
      const numHits = vals.filter((v) => !isNaN(parseFloat(v.replace(/,/g, '')))).length;
      if (vals.length > 0 && numHits >= vals.length * 0.6) {
        numericCols.push(c);
      }
    }

    if (numericCols.length === 3) {
      assign(numericCols[0], 'issuedOldKg');
      assign(numericCols[1], 'rawWater');
      assign(numericCols[2], 'jarTest');
    } else if (numericCols.length >= 4) {
      // Check if first numeric looks like large balance or received
      assign(numericCols[0], 'issuedOldKg');
      assign(numericCols[1], 'balanceRef');
      assign(numericCols[2], 'rawWater');
      if (numericCols.length >= 5) {
        assign(numericCols[numericCols.length - 1], 'jarTest');
      }
    }

    return mapping;
  }

  /**
   * Convert grid + column mapping into grouped monthly datasets.
   */
  function buildMonthlyDatasets(grid, mapping, hasHeader, fallbackMeta) {
    const startRow = hasHeader ? 1 : 0;
    const monthsMap = new Map();
    let pendingOpeningRef = null;
    let currentKey = 'default';

    // Determine date order (DMY vs MDY) across the entire pasted date column
    const dateColIdx = mapping.indexOf('date');
    let dateOrder = fallbackMeta.dateOrder || 'auto';
    if (dateOrder === 'auto') {
      if (dateColIdx >= 0) {
        const allDates = grid.slice(startRow).map((r) => r[dateColIdx] ?? '');
        dateOrder = detectDateOrder(allDates);
      } else {
        dateOrder = 'DMY';
      }
    }

    for (let r = startRow; r < grid.length; r++) {
      const cells = grid[r];
      const rowObj = {
        date: '',
        docNo: '',
        receivedKg: 0,
        receiverName: '',
        issuedOldKg: 0,
        issuedNewKg: null,
        rawWater: 0,
        jarTest: '',
        workDetail: 'ผลิต',
        requesterName: '',
        approverName: '',
        note: '',
        locked: false,
        _balanceRef: null
      };

      mapping.forEach((fieldKey, cIdx) => {
        if (fieldKey === 'skip') return;
        const val = cells[cIdx] ?? '';
        if (fieldKey === 'receivedKg' || fieldKey === 'issuedOldKg' || fieldKey === 'rawWater') {
          rowObj[fieldKey] = parseNum(val);
        } else if (fieldKey === 'jarTest') {
          const jt = parseNum(val);
          rowObj.jarTest = jt > 0 ? jt : '';
        } else if (fieldKey === 'balanceRef') {
          const cleaned = String(val).replace(/,/g, '').trim();
          if (cleaned !== '' && !isNaN(parseFloat(cleaned))) {
            rowObj._balanceRef = parseFloat(cleaned);
          }
        } else {
          rowObj[fieldKey] = String(val).trim();
        }
      });

      // Skip summary rows like "รวม"
      if (rowObj.date.includes('รวม') || rowObj.date.toLowerCase() === 'total') {
        continue;
      }

      // Opening balance row (no date, has balanceRef, zero issued/water)
      if (!rowObj.date && rowObj._balanceRef !== null && rowObj.issuedOldKg === 0 && rowObj.rawWater === 0) {
        pendingOpeningRef = rowObj._balanceRef;
        continue;
      }

      // Skip completely empty rows
      if (!rowObj.date && rowObj.issuedOldKg === 0 && rowObj.rawWater === 0 && rowObj.receivedKg === 0) {
        continue;
      }

      const dInfo = parseDateInfo(rowObj.date, dateOrder);
      if (dInfo) {
        currentKey = dInfo.key;
        if (dInfo.formattedDMY) {
          rowObj.date = dInfo.formattedDMY;
        }
      }

      if (!monthsMap.has(currentKey)) {
        monthsMap.set(currentKey, {
          key: currentKey,
          monthName: dInfo ? `${dInfo.monthName} ${dInfo.yearBE}` : fallbackMeta.monthName || 'เดือนที่นำเข้า',
          openingBalance: null,
          rows: []
        });
      }

      const bucket = monthsMap.get(currentKey);
      if (bucket.openingBalance === null && pendingOpeningRef !== null) {
        bucket.openingBalance = pendingOpeningRef;
        pendingOpeningRef = null;
      }
      bucket.rows.push(rowObj);
    }

    // Sort buckets chronologically and infer openingBalance if needed
    const buckets = Array.from(monthsMap.values()).sort((a, b) => a.key.localeCompare(b.key));
    let runningEndBal = fallbackMeta.openingBalance ?? 0;

    buckets.forEach((b, idx) => {
      if (b.openingBalance === null) {
        const firstRow = b.rows[0];
        if (firstRow && firstRow._balanceRef !== null) {
          b.openingBalance = Math.round((firstRow._balanceRef - firstRow.receivedKg + firstRow.issuedOldKg) * 100) / 100;
        } else if (idx === 0) {
          b.openingBalance = fallbackMeta.openingBalance ?? 0;
        } else {
          b.openingBalance = runningEndBal;
        }
      }

      // Compute ending balance for chaining next month
      let balCents = Math.round(b.openingBalance * 100);
      b.rows.forEach((r) => {
        balCents = balCents + Math.round(r.receivedKg * 100) - Math.round(r.issuedOldKg * 100);
        delete r._balanceRef;
      });
      runningEndBal = balCents / 100;
    });

    return buckets;
  }

  global.SmartImporter = {
    IMPORT_FIELDS,
    parseRawGrid,
    detectHeaderRow,
    detectDateOrder,
    guessColumnMapping,
    buildMonthlyDatasets,
    parseDateInfo
  };
})(window);
