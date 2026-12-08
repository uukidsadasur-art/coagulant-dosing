(function () {
  'use strict';

  const STATE_KEY = 'coagulant_app_state_v2';
  const { optimizeDosing, calcPpm, round2, resolveJarTestTargets } = window.CoagulantOptimizer;
  const { DEFAULT_TEMPLATE, AVAILABLE_FIELDS, loadTemplates, saveTemplates, renderFormHtml, formatNumber } =
    window.FormTemplateManager;
  const { IMPORT_FIELDS, parseRawGrid, detectHeaderRow, detectDateOrder, guessColumnMapping, buildMonthlyDatasets } =
    window.SmartImporter;

  function createSampleData() {
    const rawList = [
      ['01/10/2026', 0, 25.17, 290, '', 'ฐปกร'],
      ['02/10/2026', 0, 23.71, 320, 78, 'ฐปกร'],
      ['03/10/2026', 0, 29.39, 340, '', 'ฐปกร'],
      ['04/10/2026', 0, 28.76, 360, '', 'ธนภูมิ'],
      ['05/10/2026', 0, 19.13, 310, '', 'ธนภูมิ'],
      ['06/10/2026', 0, 30.29, 355, '', 'ธนภูมิ'],
      ['07/10/2026', 0, 20.12, 330, '', 'ธนภูมิ'],
      ['08/10/2026', 0, 29.63, 345, '', 'ฐปกร'],
      ['09/10/2026', 0, 24.30, 350, 74, 'ฐปกร'],
      ['10/10/2026', 0, 30.99, 380, '', 'ฐปกร'],
      ['11/10/2026', 0, 19.99, 315, '', 'ฐปกร'],
      ['12/10/2026', 0, 50.20, 520, '', 'ฐปกร'],
      ['13/10/2026', 0, 28.85, 365, '', 'ธนภูมิ'],
      ['14/10/2026', 0, 23.01, 340, '', 'ธนภูมิ'],
      ['15/10/2026', 0, 23.47, 335, '', 'ธนภูมิ'],
      ['16/10/2026', 0, 19.51, 310, 72, 'ธนภูมิ'],
      ['17/10/2026', 0, 24.07, 345, '', 'ธนภูมิ'],
      ['18/10/2026', 0, 25.70, 350, '', 'ฐปกร'],
      ['19/10/2026', 0, 25.18, 340, '', 'ฐปกร'],
      ['20/10/2026', 0, 19.13, 300, '', 'ฐปกร'],
      ['21/10/2026', 0, 40.14, 460, '', 'ฐปกร'],
      ['22/10/2026', 0, 13.66, 260, '', 'ฐปกร'],
      ['23/10/2026', 0, 26.02, 355, 76, 'ธนภูมิ'],
      ['24/10/2026', 0, 21.94, 325, '', 'ธนภูมิ'],
      ['25/10/2026', 0, 23.27, 330, '', 'ธนภูมิ'],
      ['26/10/2026', 0, 33.20, 410, '', 'ธนภูมิ'],
      ['27/10/2026', 0, 27.84, 365, '', 'ธนภูมิ'],
      ['28/10/2026', 0, 23.71, 335, '', 'ฐปกร'],
      ['29/10/2026', 0, 66.31, 690, '', 'ฐปกร'],
      ['30/10/2026', 0, 66.91, 700, '', 'ฐปกร'],
      ['31/10/2026', 0, 26.80, 350, '', 'ฐปกร']
    ];

    return {
      siteName: 'โครงการวังจันทร์-วัลเลย์',
      chemicalName: 'ALUM',
      options: {
        tolerancePct: 20,
        jarMode: 'forward',
        style: 'balanced'
      },
      activeMonthIdx: 0,
      months: [
        {
          key: '2026-10',
          monthName: 'ตุลาคม 2569',
          openingBalance: 5396.23,
          rows: rawList.map((item, idx) => ({
            date: item[0],
            docNo: `69/10/${String(idx + 1).padStart(3, '0')}`,
            receivedKg: item[1],
            receiverName: '',
            issuedOldKg: item[2],
            issuedNewKg: null,
            rawWater: item[3],
            jarTest: item[4],
            workDetail: 'ผลิต',
            requesterName: item[5],
            approverName: '',
            note: '',
            locked: false
          }))
        }
      ]
    };
  }

  let templates = loadTemplates();
  let activeTemplateId = templates[0].id;
  let editingTemplateId = templates[0].id;
  let state = loadState();
  let lastResult = null;
  let printAllMode = false;

  // Paste mapper temporary state
  let pasteGrid = [];
  let pasteHasHeader = false;
  let pasteMapping = [];

  function getActiveMonth() {
    if (!state.months || state.months.length === 0) {
      state = createSampleData();
    }
    if (state.activeMonthIdx < 0 || state.activeMonthIdx >= state.months.length) {
      state.activeMonthIdx = 0;
    }
    return state.months[state.activeMonthIdx];
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.months) && parsed.months.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      // ignore
    }
    return createSampleData();
  }

  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) {
      // ignore
    }
  }

  function computeMonthResult(monthObj, runOptimize = false) {
    if (runOptimize || monthObj.rows.every((r) => r.issuedNewKg === null || r.issuedNewKg === undefined)) {
      const res = optimizeDosing(monthObj.rows, parseFloat(monthObj.openingBalance) || 0, state.options);
      monthObj.rows.forEach((r, i) => {
        r.issuedNewKg = res.rows[i].issuedNewKg;
      });
      return res;
    }

    const jarTargets = resolveJarTestTargets(monthObj.rows, state.options.jarMode);
    const tol = (parseFloat(state.options.tolerancePct) || 20) / 100;
    const opening = parseFloat(monthObj.openingBalance) || 0;
    let balOld = Math.round(opening * 100);
    let balNew = Math.round(opening * 100);
    let totalRec = 0;
    let totalOld = 0;
    let totalNew = 0;
    let totalWater = 0;
    let hasNeg = false;

    const rows = monthObj.rows.map((r, i) => {
      const recC = Math.round((parseFloat(r.receivedKg) || 0) * 100);
      const oldC = Math.round((parseFloat(r.issuedOldKg) || 0) * 100);
      const newC = Math.round((parseFloat(r.issuedNewKg) || 0) * 100);
      const water = parseFloat(r.rawWater) || 0;

      balOld = balOld + recC - oldC;
      balNew = balNew + recC - newC;
      if (balNew < 0) hasNeg = true;

      totalRec += recC;
      totalOld += oldC;
      totalNew += newC;
      totalWater += water;

      const ppmOld = calcPpm(oldC / 100, water);
      const ppmNew = calcPpm(newC / 100, water);
      const jt = jarTargets[i];

      let status = '-';
      let isPass = true;
      if (water <= 0 && newC === 0) {
        status = 'ไม่เดินระบบ';
      } else if (jt !== null && jt > 0) {
        isPass = ppmNew >= jt * (1 - tol) - 1e-6 && ppmNew <= jt * (1 + tol) + 1e-6;
        status = isPass ? 'ผ่าน' : 'ไม่ผ่าน';
      } else {
        status = 'ไม่มี Jar test';
      }

      return {
        ...r,
        issuedOldKg: oldC / 100,
        issuedNewKg: newC / 100,
        balanceOld: balOld / 100,
        balanceNew: balNew / 100,
        ppmOld: round2(ppmOld),
        ppmNew: round2(ppmNew),
        effectiveJarTest: jt !== null ? round2(jt) : null,
        minPpm: jt !== null ? round2(jt * (1 - tol)) : null,
        maxPpm: jt !== null ? round2(jt * (1 + tol)) : null,
        status,
        isPass
      };
    });

    const warnings = [];
    if (Math.abs(totalOld - totalNew) > 0) {
      warnings.push(
        `ยอดรวมเบิกใหม่ (${(totalNew / 100).toFixed(2)} Kg) ยังไม่เท่ากับยอดรวมเบิกเดิม (${(totalOld / 100).toFixed(2)} Kg) กรุณากดปุ่ม "เกลี่ยเดือนนี้"`
      );
    }
    if (hasNeg) {
      warnings.push('มียอดคงเหลือระหว่างเดือนติดลบในบางวัน');
    }

    return {
      rows,
      warnings,
      summary: {
        openingBalance: round2(opening),
        totalReceived: totalRec / 100,
        totalIssuedOld: totalOld / 100,
        totalIssuedNew: totalNew / 100,
        endingBalanceOld: rows.length ? rows[rows.length - 1].balanceOld : round2(opening),
        endingBalanceNew: rows.length ? rows[rows.length - 1].balanceNew : round2(opening),
        totalWater: round2(totalWater),
        avgPpmOld: totalWater > 0 ? round2((totalOld / 100 / totalWater) * 1000) : 0,
        avgPpmNew: totalWater > 0 ? round2((totalNew / 100 / totalWater) * 1000) : 0,
        passCount: rows.filter((r) => r.isPass).length,
        totalDays: rows.length
      }
    };
  }

  function renderAll(runOptimize = false) {
    const activeMonth = getActiveMonth();
    const res = computeMonthResult(activeMonth, runOptimize);
    lastResult = res;
    saveState();

    renderMonthBar();
    syncMetaInputs(activeMonth);
    renderKpis(res.summary);
    renderWarnings(res.warnings);
    renderTable(res.rows);
    renderChart(res.rows);
    renderPdfTab(res);
    renderTemplateManager();
  }

  function renderMonthBar() {
    const bar = document.getElementById('month-bar');
    if (!bar) return;
    bar.innerHTML =
      `<span style="font-size:12px; color:#64748b; font-weight:700; margin-right:4px;">เลือกเดือน (${state.months.length} เดือน):</span>` +
      state.months
        .map(
          (m, idx) => `
        <button class="month-pill ${idx === state.activeMonthIdx ? 'active' : ''}" data-month-idx="${idx}">
          ${escapeAttr(m.monthName)} (${m.rows.length} วัน)
        </button>
      `
        )
        .join('');
  }

  function syncMetaInputs(activeMonth) {
    document.getElementById('meta-site').value = state.siteName || '';
    document.getElementById('meta-chemical').value = state.chemicalName || '';
    document.getElementById('meta-month').value = activeMonth.monthName || '';
    document.getElementById('meta-opening').value = activeMonth.openingBalance ?? 0;
    document.getElementById('opt-tolerance').value = state.options.tolerancePct ?? 20;
    document.getElementById('opt-jar-mode').value = state.options.jarMode || 'forward';
    document.getElementById('opt-style').value = state.options.style || 'balanced';
  }

  function renderKpis(s) {
    const diffKg = round2(s.totalIssuedNew - s.totalIssuedOld);
    const exactMatch = Math.abs(diffKg) < 0.005;
    const passPct = s.totalDays > 0 ? Math.round((s.passCount / s.totalDays) * 100) : 0;

    document.getElementById('kpi-grid').innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">ยอดยกมา / รับเข้า</div>
        <div class="kpi-value">${formatNumber(s.openingBalance, 2)} <small style="font-size:12px">Kg</small></div>
        <div class="kpi-sub">รับเข้าทั้งเดือน: ${formatNumber(s.totalReceived, 2)} Kg</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ยอดรวมเบิก (เดิม → ใหม่)</div>
        <div class="kpi-value">${formatNumber(s.totalIssuedNew, 2)} <small style="font-size:12px">Kg</small></div>
        <div class="kpi-sub">
          เดิม: ${formatNumber(s.totalIssuedOld, 2)} Kg
          <span class="badge ${exactMatch ? 'badge-pass' : 'badge-fail'}">${exactMatch ? 'ตรงกัน 100%' : 'ต่าง ' + diffKg}</span>
        </div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">คงเหลือสิ้นเดือน</div>
        <div class="kpi-value">${formatNumber(s.endingBalanceNew, 2)} <small style="font-size:12px">Kg</small></div>
        <div class="kpi-sub">เดิม: ${formatNumber(s.endingBalanceOld, 2)} Kg</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ปริมาณน้ำดิบรวม</div>
        <div class="kpi-value">${formatNumber(s.totalWater, 0)} <small style="font-size:12px">m³</small></div>
        <div class="kpi-sub">ppm เฉลี่ย: ${formatNumber(s.avgPpmNew, 2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ผลเทียบเกณฑ์ Jar test</div>
        <div class="kpi-value">${s.passCount} / ${s.totalDays} <small style="font-size:12px">วัน</small></div>
        <div class="kpi-sub"><span class="badge ${passPct === 100 ? 'badge-pass' : 'badge-warn'}">ผ่าน ${passPct}%</span></div>
      </div>
    `;
  }

  function renderWarnings(warnings) {
    const box = document.getElementById('warnings-box');
    if (!warnings || warnings.length === 0) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = warnings.map((w) => `<div class="alert-box alert-warn">⚠️ ${w}</div>`).join('');
  }

  function renderTable(rows) {
    const tbody = document.getElementById('daily-tbody');
    const workOptions = ['', 'ผลิต', 'ล้างกรอง', 'จัดการตะกอน', 'โอนย้าย', 'อื่นๆ'];

    tbody.innerHTML = rows
      .map(
        (r, i) => `
      <tr>
        <td class="center-cell">
          <button class="lock-btn ${r.locked ? 'locked' : ''}" data-action="toggle-lock" data-idx="${i}" title="${r.locked ? 'ล็อกอยู่ (คลิกเพื่อปลดล็อก)' : 'คลิกเพื่อล็อกค่าวันนี้'}">
            ${r.locked ? '🔒' : '🔓'}
          </button>
        </td>
        <td><input class="cell-input" data-field="date" data-idx="${i}" value="${escapeAttr(r.date)}" style="width:86px" /></td>
        <td><input class="cell-input" data-field="docNo" data-idx="${i}" value="${escapeAttr(r.docNo || '')}" style="width:82px" /></td>
        <td><input class="cell-input num-input" type="number" step="0.01" data-field="receivedKg" data-idx="${i}" value="${r.receivedKg || ''}" style="width:74px" /></td>
        <td><input class="cell-input" data-field="receiverName" data-idx="${i}" value="${escapeAttr(r.receiverName || '')}" style="width:68px" /></td>
        <td><input class="cell-input num-input" type="number" step="0.01" data-field="issuedOldKg" data-idx="${i}" value="${r.issuedOldKg}" style="width:74px" /></td>
        <td><input class="cell-input num-input" type="number" step="1" data-field="rawWater" data-idx="${i}" value="${r.rawWater}" style="width:74px" /></td>
        <td class="num-cell" style="color:#64748b">${r.rawWater > 0 ? formatNumber(r.ppmOld, 2) : '-'}</td>
        <td class="col-new">
          <input class="cell-input num-input" type="number" step="0.01" data-field="issuedNewKg" data-idx="${i}" value="${Number(r.issuedNewKg).toFixed(2)}" style="width:76px; font-weight:700; color:#0369a1" />
        </td>
        <td class="num-cell col-new">${r.rawWater > 0 ? formatNumber(r.ppmNew, 2) : '0.00'}</td>
        <td class="col-jar">
          <input class="cell-input num-input" type="number" step="0.1" data-field="jarTest" data-idx="${i}" value="${r.jarTest || ''}" placeholder="-" style="width:62px" />
        </td>
        <td class="center-cell" style="font-size:11px; color:#475569">
          ${r.minPpm !== null ? `${r.minPpm.toFixed(1)} – ${r.maxPpm.toFixed(1)}` : '-'}
        </td>
        <td class="center-cell">
          <span class="badge ${r.isPass ? 'badge-pass' : 'badge-fail'}">${r.status}</span>
        </td>
        <td class="num-cell" style="${r.balanceNew < 0 ? 'color:#dc2626;font-weight:700' : ''}">${formatNumber(r.balanceNew, 2)}</td>
        <td>
          <select class="cell-input" data-field="workDetail" data-idx="${i}" style="width:92px">
            ${workOptions.map((opt) => `<option value="${opt}" ${r.workDetail === opt ? 'selected' : ''}>${opt || '-'}</option>`).join('')}
          </select>
        </td>
        <td><input class="cell-input" data-field="requesterName" data-idx="${i}" value="${escapeAttr(r.requesterName || '')}" style="width:72px" /></td>
        <td><input class="cell-input" data-field="approverName" data-idx="${i}" value="${escapeAttr(r.approverName || '')}" style="width:72px" /></td>
        <td><input class="cell-input" data-field="note" data-idx="${i}" value="${escapeAttr(r.note || '')}" style="width:90px" /></td>
        <td class="center-cell"><button class="btn btn-sm" data-action="delete-row" data-idx="${i}" title="ลบแถว">🗑️</button></td>
      </tr>
    `
      )
      .join('');
  }

  function renderChart(rows) {
    const container = document.getElementById('ppm-chart');
    if (!rows || rows.length === 0) {
      container.innerHTML = '<p style="color:#64748b">ไม่มีข้อมูล</p>';
      return;
    }

    const W = Math.max(760, rows.length * 28);
    const H = 250;
    const padL = 46;
    const padR = 20;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = [];
    rows.forEach((r) => {
      if (r.rawWater > 0) allVals.push(r.ppmOld, r.ppmNew);
      if (r.maxPpm !== null) allVals.push(r.maxPpm);
      if (r.minPpm !== null) allVals.push(r.minPpm);
    });

    const minVal = Math.max(0, Math.floor((Math.min(...allVals, 0) - 5) / 10) * 10);
    const maxVal = Math.ceil((Math.max(...allVals, 100) + 5) / 10) * 10;
    const range = Math.max(10, maxVal - minVal);

    const xAt = (i) => padL + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
    const yAt = (v) => padT + plotH - ((v - minVal) / range) * plotH;

    let gridSvg = '';
    for (let k = 0; k <= 5; k++) {
      const val = minVal + (range * k) / 5;
      const y = yAt(val);
      gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-width="1" />`;
      gridSvg += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${val.toFixed(0)}</text>`;
    }

    const upperPts = [];
    const lowerPts = [];
    rows.forEach((r, i) => {
      if (r.maxPpm !== null && r.minPpm !== null) {
        upperPts.push(`${xAt(i)},${yAt(r.maxPpm)}`);
        lowerPts.unshift(`${xAt(i)},${yAt(r.minPpm)}`);
      }
    });
    const bandSvg =
      upperPts.length > 1
        ? `<polygon points="${upperPts.concat(lowerPts).join(' ')}" fill="rgba(34, 197, 94, 0.16)" />`
        : '';

    const buildLine = (getter, color, width, dash = '') => {
      const pts = rows
        .map((r, i) => {
          const v = getter(r);
          return v !== null && v > 0 ? `${xAt(i)},${yAt(v)}` : null;
        })
        .filter(Boolean);
      if (pts.length < 2) return '';
      return `<polyline fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts.join(' ')}" />`;
    };

    const jarLine = buildLine((r) => r.effectiveJarTest, '#16a34a', 1.8, '5,4');
    const oldLine = buildLine((r) => (r.rawWater > 0 ? r.ppmOld : null), '#ef4444', 1.6, '3,3');
    const newLine = buildLine((r) => (r.rawWater > 0 ? r.ppmNew : null), '#0284c7', 2.6, '');

    let dotsAndLabels = '';
    rows.forEach((r, i) => {
      const x = xAt(i);
      const dayLabel = (r.date || '').split(/[\/\s\-]/)[0] || i + 1;
      if (i % 2 === 0 || rows.length <= 16) {
        dotsAndLabels += `<text x="${x}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#475569">${dayLabel}</text>`;
      }
      if (r.rawWater > 0) {
        dotsAndLabels += `<circle cx="${x}" cy="${yAt(r.ppmNew)}" r="3.2" fill="#0284c7"><title>${r.date}: ใหม่ ${r.ppmNew} ppm (เดิม ${r.ppmOld})</title></circle>`;
      }
      if (r.jarTest) {
        dotsAndLabels += `<circle cx="${x}" cy="${yAt(r.jarTest)}" r="4" fill="#16a34a" stroke="#fff" stroke-width="1"><title>Jar test ${r.date}: ${r.jarTest} ppm</title></circle>`;
      }
    });

    container.innerHTML = `
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block">
        ${gridSvg}
        ${bandSvg}
        ${jarLine}
        ${oldLine}
        ${newLine}
        ${dotsAndLabels}
      </svg>
    `;
  }

  // =========================================================
  // TAB 2: PDF PREVIEW & EXPORT
  // =========================================================
  function renderPdfTab(res) {
    const sel = document.getElementById('pdf-template-select');
    sel.innerHTML = templates.map((t) => `<option value="${t.id}" ${t.id === activeTemplateId ? 'selected' : ''}>${escapeAttr(t.name)}</option>`).join('');

    const tpl = templates.find((t) => t.id === activeTemplateId) || templates[0];
    if (!tpl.signatures) tpl.signatures = [];
    while (tpl.signatures.length < 2) {
      tpl.signatures.push({ roleLabel: 'ผู้ตรวจสอบ', name: '', position: '', date: '' });
    }

    document.getElementById('sig1-name').value = tpl.signatures[0].name || '';
    document.getElementById('sig1-pos').value = tpl.signatures[0].position || '';
    document.getElementById('sig1-date').value = tpl.signatures[0].date || '';
    document.getElementById('sig2-name').value = tpl.signatures[1].name || '';
    document.getElementById('sig2-pos').value = tpl.signatures[1].position || '';
    document.getElementById('sig2-date').value = tpl.signatures[1].date || '';

    const mt = parseFloat(document.getElementById('margin-top').value) || 8;
    const mb = parseFloat(document.getElementById('margin-bottom').value) || 8;
    const ml = parseFloat(document.getElementById('margin-left').value) || 8;
    const mr = parseFloat(document.getElementById('margin-right').value) || 8;
    const fontSize = parseFloat(document.getElementById('pdf-font-size').value) || 8.8;

    document.getElementById('dynamic-print-style').textContent = `
      @media print {
        @page { size: A4 ${tpl.orientation || 'portrait'}; margin: 0; }
      }
      .a4-sheet { padding: ${mt}mm ${mr}mm ${mb}mm ${ml}mm !important; }
      table.form-table { font-size: ${fontSize}pt !important; }
    `;

    const container = document.getElementById('a4-preview-container');
    if (printAllMode) {
      container.innerHTML = state.months
        .map((m) => {
          const mRes = computeMonthResult(m, false);
          return renderFormHtml(
            tpl,
            {
              meta: {
                siteName: state.siteName,
                chemicalName: state.chemicalName,
                monthName: m.monthName,
                openingBalance: m.openingBalance
              }
            },
            mRes
          );
        })
        .join('');
    } else {
      const m = getActiveMonth();
      container.innerHTML = renderFormHtml(
        tpl,
        {
          meta: {
            siteName: state.siteName,
            chemicalName: state.chemicalName,
            monthName: m.monthName,
            openingBalance: m.openingBalance
          }
        },
        res
      );
    }
  }

  // =========================================================
  // TAB 3: TEMPLATE MANAGER
  // =========================================================
  function renderTemplateManager() {
    const listEl = document.getElementById('template-list');
    listEl.innerHTML = templates
      .map(
        (t) => `
      <div class="template-item ${t.id === editingTemplateId ? 'active' : ''}" data-tpl-id="${t.id}">
        <div style="font-weight:700">${escapeAttr(t.name)}</div>
        <div style="font-size:11px; color:#64748b">${t.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'} • ${t.columns.length} คอลัมน์ ${t.isBuiltIn ? '• มาตรฐาน' : ''}</div>
      </div>
    `
      )
      .join('');

    const tpl = templates.find((t) => t.id === editingTemplateId) || templates[0];
    const editorEl = document.getElementById('template-editor');

    const colsHtml = tpl.columns
      .map(
        (c, idx) => `
      <div class="col-editor-row">
        <input class="cell-input" style="border:1px solid #cbd5e1" data-col-prop="label" data-col-idx="${idx}" value="${escapeAttr(c.label)}" placeholder="หัวคอลัมน์" />
        <select class="cell-input" style="border:1px solid #cbd5e1" data-col-prop="field" data-col-idx="${idx}">
          ${AVAILABLE_FIELDS.map((f) => `<option value="${f.key}" ${c.field === f.key ? 'selected' : ''}>${f.label}</option>`).join('')}
          <option value="static" ${c.field === 'static' ? 'selected' : ''}>ข้อความคงที่ / ช่องว่าง</option>
        </select>
        <input class="cell-input" style="border:1px solid #cbd5e1" data-col-prop="width" data-col-idx="${idx}" value="${escapeAttr(c.width || '')}" placeholder="10%" />
        <select class="cell-input" style="border:1px solid #cbd5e1" data-col-prop="align" data-col-idx="${idx}">
          <option value="center" ${c.align === 'center' ? 'selected' : ''}>กลาง</option>
          <option value="left" ${c.align === 'left' ? 'selected' : ''}>ซ้าย</option>
          <option value="right" ${c.align === 'right' ? 'selected' : ''}>ขวา</option>
        </select>
        <input class="cell-input" style="border:1px solid #cbd5e1" data-col-prop="subLabel" data-col-idx="${idx}" value="${escapeAttr(c.subLabel || '')}" placeholder="หน่วยย่อย" />
        <div class="btn-group" style="gap:3px">
          <button class="btn btn-sm" data-col-act="up" data-col-idx="${idx}">↑</button>
          <button class="btn btn-sm" data-col-act="down" data-col-idx="${idx}">↓</button>
          <button class="btn btn-sm" data-col-act="del" data-col-idx="${idx}">✕</button>
        </div>
      </div>
    `
      )
      .join('');

    editorEl.innerHTML = `
      <div style="border:1px solid #cbd5e1; border-radius:8px; padding:14px; background:#f8fafc;">
        <div class="card-header">
          <h3 style="margin:0; font-size:15px">แก้ไขแม่แบบ: ${escapeAttr(tpl.name)}</h3>
          <div class="btn-group">
            <button class="btn btn-sm btn-primary" id="btn-use-this-tpl">✓ ใช้แบบฟอร์มนี้แสดงผล PDF</button>
            ${!tpl.isBuiltIn ? `<button class="btn btn-sm btn-danger" id="btn-del-tpl">ลบแม่แบบ</button>` : ''}
          </div>
        </div>
        <div class="grid-form" style="margin-bottom:12px;">
          <div class="field">
            <label>ชื่อแม่แบบ</label>
            <input type="text" id="tpl-name" value="${escapeAttr(tpl.name)}" />
          </div>
          <div class="field">
            <label>หัวข้อฟอร์ม (แถบสี)</label>
            <input type="text" id="tpl-title" value="${escapeAttr(tpl.formTitle)}" />
          </div>
          <div class="field">
            <label>ข้อความบนสุด (Tagline)</label>
            <input type="text" id="tpl-tagline" value="${escapeAttr(tpl.companyTagline)}" />
          </div>
          <div class="field">
            <label>การจัดวางหน้ากระดาษ</label>
            <select id="tpl-orient">
              <option value="portrait" ${tpl.orientation === 'portrait' ? 'selected' : ''}>แนวตั้ง (Portrait A4)</option>
              <option value="landscape" ${tpl.orientation === 'landscape' ? 'selected' : ''}>แนวนอน (Landscape A4)</option>
            </select>
          </div>
          <div class="field">
            <label>สีแถบหัวข้อ</label>
            <input type="color" id="tpl-banner-bg" value="${tpl.bannerBg || '#ffff00'}" style="height:34px" />
          </div>
          <div class="field">
            <label>สีหัวตาราง</label>
            <input type="color" id="tpl-header-bg" value="${tpl.headerBg || '#b7dee8'}" style="height:34px" />
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:13px">คอลัมน์ในตาราง (หัวคอลัมน์ | ดึงข้อมูลจาก | ความกว้าง | จัดแนว | หน่วยย่อย)</strong>
          <button class="btn btn-sm" id="btn-add-col">+ เพิ่มคอลัมน์</button>
        </div>
        ${colsHtml}
      </div>
    `;
  }

  // =========================================================
  // SMART PASTE PREVIEW & COLUMN MAPPER
  // =========================================================
  function renderPastePreview() {
    const wrap = document.getElementById('paste-preview-wrap');
    const table = document.getElementById('paste-preview-table');
    const badge = document.getElementById('paste-summary-badge');

    if (!pasteGrid.length) {
      wrap.style.display = 'none';
      badge.textContent = '';
      return;
    }

    const numCols = pasteMapping.length;
    const dataRows = pasteHasHeader ? pasteGrid.slice(1) : pasteGrid;
    const previewRows = dataRows.slice(0, 6);

    const headerDropdowns = pasteMapping
      .map(
        (mappedKey, cIdx) => `
      <th style="min-width:125px; background:#e0f2fe;">
        <div style="font-size:11px; color:#64748b; margin-bottom:3px;">
          คอลัมน์ ${cIdx + 1}${pasteHasHeader && pasteGrid[0][cIdx] ? `: ${escapeAttr(pasteGrid[0][cIdx])}` : ''}
        </div>
        <select class="cell-input paste-col-map" data-col-idx="${cIdx}" style="border:1px solid #0284c7; background:#fff; font-weight:600;">
          ${IMPORT_FIELDS.map((f) => `<option value="${f.key}" ${mappedKey === f.key ? 'selected' : ''}>${f.label}</option>`).join('')}
        </select>
      </th>
    `
      )
      .join('');

    const bodyHtml = previewRows
      .map(
        (row) => `
      <tr>
        ${Array.from({ length: numCols })
          .map((_, cIdx) => `<td>${escapeAttr(row[cIdx] ?? '')}</td>`)
          .join('')}
      </tr>
    `
      )
      .join('');

    table.innerHTML = `<thead><tr>${headerDropdowns}</tr></thead><tbody>${bodyHtml}</tbody>`;
    wrap.style.display = 'block';

    const dateColIdx = pasteMapping.indexOf('date');
    let dateHint = '';
    if (dateColIdx >= 0) {
      const selOrder = document.getElementById('paste-date-order').value;
      const detected = selOrder === 'auto' ? detectDateOrder(dataRows.map((r) => r[dateColIdx] ?? '')) : selOrder;
      dateHint = ` • รูปแบบวันที่: ${detected === 'MDY' ? 'เดือน/วัน/ปี (MM/DD/YYYY)' : 'วัน/เดือน/ปี (DD/MM/YYYY)'}`;
    }
    badge.textContent = `พบทั้งหมด ${dataRows.length} แถว • ${numCols} คอลัมน์${dateHint}`;
  }

  // =========================================================
  // EVENT HANDLERS
  // =========================================================
  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
        if (btn.dataset.tab === 'pdf' && lastResult) {
          printAllMode = false;
          renderPdfTab(lastResult);
        }
      });
    });

    // Month switcher
    document.getElementById('month-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('.month-pill');
      if (!btn) return;
      state.activeMonthIdx = parseInt(btn.dataset.monthIdx, 10) || 0;
      printAllMode = false;
      renderAll(false);
    });

    // Meta & options
    ['meta-site', 'meta-chemical', 'meta-month', 'meta-opening'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        const activeMonth = getActiveMonth();
        state.siteName = document.getElementById('meta-site').value;
        state.chemicalName = document.getElementById('meta-chemical').value;
        activeMonth.monthName = document.getElementById('meta-month').value;
        activeMonth.openingBalance = parseFloat(document.getElementById('meta-opening').value) || 0;
        renderAll(false);
      });
    });

    ['opt-tolerance', 'opt-jar-mode', 'opt-style'].forEach((id) => {
      document.getElementById(id).addEventListener('change', () => {
        state.options.tolerancePct = parseFloat(document.getElementById('opt-tolerance').value) || 20;
        state.options.jarMode = document.getElementById('opt-jar-mode').value;
        state.options.style = document.getElementById('opt-style').value;
        renderAll(true);
      });
    });

    document.getElementById('btn-optimize').addEventListener('click', () => renderAll(true));

    document.getElementById('btn-optimize-all').addEventListener('click', () => {
      state.months.forEach((m) => computeMonthResult(m, true));
      renderAll(false);
      alert(`เกลี่ยเลข Kg ครบทั้ง ${state.months.length} เดือนเรียบร้อยแล้ว!`);
    });

    document.getElementById('btn-load-sample').addEventListener('click', () => {
      state = createSampleData();
      renderAll(true);
    });

    document.getElementById('btn-gen-days').addEventListener('click', () => {
      const val = document.getElementById('gen-month-picker').value;
      if (!val) return alert('กรุณาเลือกเดือนและปีก่อน');
      const [y, m] = val.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const thaiMonths = [
        'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
        'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
      ];
      const activeMonth = getActiveMonth();
      activeMonth.monthName = `${thaiMonths[m - 1]} ${y + 543}`;
      const newRows = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const existing = activeMonth.rows[d - 1] || {};
        newRows.push({
          date: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
          docNo: existing.docNo || '',
          receivedKg: existing.receivedKg || 0,
          receiverName: existing.receiverName || '',
          issuedOldKg: existing.issuedOldKg || 0,
          issuedNewKg: existing.issuedNewKg ?? 0,
          rawWater: existing.rawWater || 0,
          jarTest: existing.jarTest || '',
          workDetail: existing.workDetail || 'ผลิต',
          requesterName: existing.requesterName || '',
          approverName: existing.approverName || '',
          note: existing.note || '',
          locked: false
        });
      }
      activeMonth.rows = newRows;
      renderAll(true);
    });

    // Table edits
    document.getElementById('daily-tbody').addEventListener('change', (e) => {
      const el = e.target;
      const idx = parseInt(el.dataset.idx, 10);
      const field = el.dataset.field;
      if (isNaN(idx) || !field) return;

      const activeMonth = getActiveMonth();
      if (['receivedKg', 'issuedOldKg', 'issuedNewKg', 'rawWater'].includes(field)) {
        activeMonth.rows[idx][field] = parseFloat(el.value) || 0;
      } else {
        activeMonth.rows[idx][field] = el.value;
      }
      renderAll(false);
    });

    document.getElementById('daily-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const idx = parseInt(btn.dataset.idx, 10);
      const activeMonth = getActiveMonth();
      if (btn.dataset.action === 'toggle-lock') {
        activeMonth.rows[idx].locked = !activeMonth.rows[idx].locked;
        renderAll(false);
      } else if (btn.dataset.action === 'delete-row') {
        activeMonth.rows.splice(idx, 1);
        renderAll(false);
      }
    });

    document.getElementById('btn-add-row').addEventListener('click', () => {
      getActiveMonth().rows.push({
        date: '',
        docNo: '',
        receivedKg: 0,
        receiverName: '',
        issuedOldKg: 0,
        issuedNewKg: 0,
        rawWater: 0,
        jarTest: '',
        workDetail: 'ผลิต',
        requesterName: '',
        approverName: '',
        note: '',
        locked: false
      });
      renderAll(false);
    });

    document.getElementById('btn-fill-work').addEventListener('click', () => {
      getActiveMonth().rows.forEach((r) => {
        if ((parseFloat(r.issuedNewKg) || 0) > 0) r.workDetail = 'ผลิต';
      });
      renderAll(false);
    });

    document.getElementById('btn-unlock-all').addEventListener('click', () => {
      getActiveMonth().rows.forEach((r) => (r.locked = false));
      renderAll(false);
    });

    // Smart Paste Modal
    const modal = document.getElementById('paste-modal');
    document.getElementById('btn-open-paste').addEventListener('click', () => modal.classList.add('open'));
    document.getElementById('btn-close-paste').addEventListener('click', () => modal.classList.remove('open'));
    document.getElementById('btn-cancel-paste').addEventListener('click', () => modal.classList.remove('open'));

    document.getElementById('paste-textarea').addEventListener('input', () => {
      const text = document.getElementById('paste-textarea').value.trim();
      if (!text) {
        pasteGrid = [];
        pasteMapping = [];
        renderPastePreview();
        return;
      }
      pasteGrid = parseRawGrid(text);
      pasteHasHeader = detectHeaderRow(pasteGrid);
      document.getElementById('paste-has-header').checked = pasteHasHeader;
      pasteMapping = guessColumnMapping(pasteGrid, pasteHasHeader);
      renderPastePreview();
    });

    document.getElementById('paste-has-header').addEventListener('change', (e) => {
      pasteHasHeader = e.target.checked;
      if (pasteGrid.length) {
        pasteMapping = guessColumnMapping(pasteGrid, pasteHasHeader);
        renderPastePreview();
      }
    });

    document.getElementById('paste-preview-table').addEventListener('change', (e) => {
      if (e.target.classList.contains('paste-col-map')) {
        const cIdx = parseInt(e.target.dataset.colIdx, 10);
        pasteMapping[cIdx] = e.target.value;
        renderPastePreview();
      }
    });

    document.getElementById('paste-date-order').addEventListener('change', () => {
      if (pasteGrid.length) renderPastePreview();
    });

    document.getElementById('btn-apply-paste').addEventListener('click', () => {
      if (!pasteGrid.length) return alert('กรุณาวางข้อมูลในช่องด้านบนก่อน');
      const buckets = buildMonthlyDatasets(pasteGrid, pasteMapping, pasteHasHeader, {
        monthName: getActiveMonth().monthName,
        openingBalance: getActiveMonth().openingBalance,
        dateOrder: document.getElementById('paste-date-order').value
      });
      if (!buckets.length) return alert('ไม่พบแถวข้อมูลที่นำเข้าได้');

      // Auto-optimize all imported months immediately!
      buckets.forEach((b) => computeMonthResult(b, true));
      state.months = buckets;
      state.activeMonthIdx = 0;
      modal.classList.remove('open');
      renderAll(false);
      alert(`นำเข้าและเกลี่ยข้อมูลสำเร็จ ${buckets.length} เดือน!`);
    });

    // Export CSV
    document.getElementById('btn-export-csv').addEventListener('click', () => {
      if (!lastResult) return;
      const activeMonth = getActiveMonth();
      const headers = [
        'วันที่', 'เลขที่ใบเบิก', 'รับเข้า(Kg)', 'เบิกเดิม(Kg)', 'น้ำดิบ(m3)',
        'ppmเดิม', 'เบิกใหม่(Kg)', 'ppmใหม่', 'Jartest', 'สถานะ', 'คงเหลือใหม่(Kg)'
      ];
      const csvRows = [headers.join(',')];
      lastResult.rows.forEach((r) => {
        csvRows.push([
          `"${r.date}"`, `"${r.docNo || ''}"`, r.receivedKg, r.issuedOldKg.toFixed(2), r.rawWater,
          r.ppmOld.toFixed(2), r.issuedNewKg.toFixed(2), r.ppmNew.toFixed(2),
          r.jarTest || '', `"${r.status}"`, r.balanceNew.toFixed(2)
        ].join(','));
      });
      const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `coagulant_${state.chemicalName || 'data'}_${activeMonth.key}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // PDF controls
    document.getElementById('pdf-template-select').addEventListener('change', (e) => {
      activeTemplateId = e.target.value;
      renderPdfTab(lastResult);
    });

    ['margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'pdf-font-size'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => renderPdfTab(lastResult));
    });

    ['sig1-name', 'sig1-pos', 'sig1-date', 'sig2-name', 'sig2-pos', 'sig2-date'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        const tpl = templates.find((t) => t.id === activeTemplateId);
        if (!tpl) return;
        tpl.signatures[0].name = document.getElementById('sig1-name').value;
        tpl.signatures[0].position = document.getElementById('sig1-pos').value;
        tpl.signatures[0].date = document.getElementById('sig1-date').value;
        tpl.signatures[1].name = document.getElementById('sig2-name').value;
        tpl.signatures[1].position = document.getElementById('sig2-pos').value;
        tpl.signatures[1].date = document.getElementById('sig2-date').value;
        saveTemplates(templates);
        renderPdfTab(lastResult);
      });
    });

    document.getElementById('btn-print-pdf').addEventListener('click', () => {
      printAllMode = false;
      renderPdfTab(lastResult);
      window.print();
    });

    document.getElementById('btn-print-all-pdf').addEventListener('click', () => {
      printAllMode = true;
      renderPdfTab(lastResult);
      setTimeout(() => window.print(), 100);
    });

    // Template Manager events
    document.getElementById('template-list').addEventListener('click', (e) => {
      const item = e.target.closest('.template-item');
      if (!item) return;
      editingTemplateId = item.dataset.tplId;
      renderTemplateManager();
    });

    document.getElementById('btn-new-template').addEventListener('click', () => {
      const newTpl = structuredClone(DEFAULT_TEMPLATE);
      newTpl.id = 'custom-' + Date.now();
      newTpl.name = 'แบบฟอร์มใหม่ ' + (templates.length + 1);
      newTpl.isBuiltIn = false;
      templates.push(newTpl);
      editingTemplateId = newTpl.id;
      saveTemplates(templates);
      renderTemplateManager();
    });

    document.getElementById('btn-clone-template').addEventListener('click', () => {
      const src = templates.find((t) => t.id === editingTemplateId) || templates[0];
      const copy = structuredClone(src);
      copy.id = 'custom-' + Date.now();
      copy.name = src.name + ' (สำเนา)';
      copy.isBuiltIn = false;
      templates.push(copy);
      editingTemplateId = copy.id;
      saveTemplates(templates);
      renderTemplateManager();
    });

    document.getElementById('template-editor').addEventListener('input', (e) => {
      const tpl = templates.find((t) => t.id === editingTemplateId);
      if (!tpl) return;
      const el = e.target;

      if (el.id === 'tpl-name') tpl.name = el.value;
      else if (el.id === 'tpl-title') tpl.formTitle = el.value;
      else if (el.id === 'tpl-tagline') tpl.companyTagline = el.value;
      else if (el.id === 'tpl-orient') tpl.orientation = el.value;
      else if (el.id === 'tpl-banner-bg') tpl.bannerBg = el.value;
      else if (el.id === 'tpl-header-bg') tpl.headerBg = el.value;
      else if (el.dataset.colProp) {
        const idx = parseInt(el.dataset.colIdx, 10);
        tpl.columns[idx][el.dataset.colProp] = el.value;
        if (el.dataset.colProp === 'field' && el.value === 'workDetailGroup' && !tpl.columns[idx].subColumns) {
          tpl.columns[idx].subColumns = ['ผลิต', 'ล้างกรอง', 'จัดการตะกอน', 'โอนย้าย', 'อื่นๆ'];
        }
      }
      saveTemplates(templates);
      if (activeTemplateId === tpl.id && lastResult) {
        renderPdfTab(lastResult);
      }
    });

    document.getElementById('template-editor').addEventListener('click', (e) => {
      const tpl = templates.find((t) => t.id === editingTemplateId);
      if (!tpl) return;
      const btn = e.target.closest('button');
      if (!btn) return;

      if (btn.id === 'btn-use-this-tpl') {
        activeTemplateId = tpl.id;
        renderPdfTab(lastResult);
        alert(`เลือกใช้แบบฟอร์ม "${tpl.name}" สำหรับหน้า Export PDF แล้ว`);
      } else if (btn.id === 'btn-del-tpl') {
        if (!tpl.isBuiltIn && confirm('ต้องการลบแบบฟอร์มนี้ใช่หรือไม่?')) {
          templates = templates.filter((t) => t.id !== tpl.id);
          editingTemplateId = templates[0].id;
          if (activeTemplateId === tpl.id) activeTemplateId = templates[0].id;
          saveTemplates(templates);
          renderTemplateManager();
        }
      } else if (btn.id === 'btn-add-col') {
        tpl.columns.push({
          id: 'c' + Date.now(),
          label: 'คอลัมน์ใหม่',
          field: 'note',
          width: '10%',
          align: 'center'
        });
        saveTemplates(templates);
        renderTemplateManager();
      } else if (btn.dataset.colAct) {
        const idx = parseInt(btn.dataset.colIdx, 10);
        const act = btn.dataset.colAct;
        if (act === 'del') {
          tpl.columns.splice(idx, 1);
        } else if (act === 'up' && idx > 0) {
          [tpl.columns[idx - 1], tpl.columns[idx]] = [tpl.columns[idx], tpl.columns[idx - 1]];
        } else if (act === 'down' && idx < tpl.columns.length - 1) {
          [tpl.columns[idx + 1], tpl.columns[idx]] = [tpl.columns[idx], tpl.columns[idx + 1]];
        }
        saveTemplates(templates);
        renderTemplateManager();
      }
    });

    document.getElementById('btn-export-templates').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(templates, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'coagulant_form_templates.json';
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('input-import-templates').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          if (Array.isArray(imported)) {
            templates = imported;
            saveTemplates(templates);
            editingTemplateId = templates[0].id;
            renderTemplateManager();
            alert('นำเข้าแม่แบบสำเร็จ');
          }
        } catch (err) {
          alert('ไฟล์ JSON ไม่ถูกต้อง');
        }
      };
      reader.readAsText(file);
    });
  }

  function escapeAttr(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  bindEvents();
  renderAll(true);
})();
