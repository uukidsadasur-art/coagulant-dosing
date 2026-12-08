/**
 * Form Template Manager for Water Treatment Chemical Reports
 * Built-in default: TWS-FM-001_RV.00 : รายการเบิกจ่ายวัตถุดิบประจำเดือน
 */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'coagulant_form_templates_v1';

  const AVAILABLE_FIELDS = [
    { key: 'date', label: 'วันที่', align: 'center', isNumeric: false },
    { key: 'receivedKg', label: 'จำนวนที่รับเข้า (Kg)', align: 'right', isNumeric: true, sumType: 'sum' },
    { key: 'receiverName', label: 'ลงชื่อผู้รับ', align: 'center', isNumeric: false },
    { key: 'issuedNewKg', label: 'จำนวนที่เบิก (ใหม่ Kg)', align: 'right', isNumeric: true, sumType: 'sum' },
    { key: 'issuedOldKg', label: 'จำนวนที่เบิก (เดิม Kg)', align: 'right', isNumeric: true, sumType: 'sum' },
    { key: 'workDetailGroup', label: 'กลุ่มรายละเอียดงาน (5 ช่อง)', align: 'center', isGroup: true },
    { key: 'requesterName', label: 'ลงชื่อผู้เบิก', align: 'center', isNumeric: false },
    { key: 'approverName', label: 'ลงชื่อผู้อนุมัติเบิก', align: 'center', isNumeric: false },
    { key: 'balanceNew', label: 'คงเหลือ (ใหม่ Kg)', align: 'right', isNumeric: true, sumType: 'ending' },
    { key: 'rawWater', label: 'ปริมาณน้ำดิบ (m³)', align: 'right', isNumeric: true, sumType: 'sum' },
    { key: 'ppmNew', label: 'ความเข้มข้น ppm (ใหม่)', align: 'right', isNumeric: true, sumType: 'avgPpm' },
    { key: 'jarTest', label: 'ค่า Jar test (ppm)', align: 'right', isNumeric: true },
    { key: 'status', label: 'สถานะ (ผ่าน/ไม่ผ่าน)', align: 'center', isNumeric: false },
    { key: 'docNo', label: 'เลขที่ใบเบิก', align: 'center', isNumeric: false },
    { key: 'note', label: 'หมายเหตุ', align: 'left', isNumeric: false }
  ];

  const DEFAULT_TEMPLATE = {
    id: 'tws-fm-001-rv00',
    name: 'TWS-FM-001_RV.00 (มาตรฐาน Eastwater)',
    isBuiltIn: true,
    companyTagline: 'eastwater : เป็นผู้นำในการบริหารจัดการน้ำครบวงจรของประเทศ',
    formTitle: 'TWS-FM-001_RV.00 : รายการเบิกจ่ายวัตถุดิบประจำเดือน',
    bannerBg: '#ffff00',
    headerBg: '#b7dee8',
    orientation: 'portrait',
    margins: { top: 8, right: 8, bottom: 8, left: 8 },
    showOpeningRow: true,
    showTotalRow: true,
    columns: [
      { id: 'c1', label: 'วันที่', field: 'date', width: '9%', align: 'center' },
      { id: 'c2', label: 'จำนวนที่รับเข้า', subLabel: '( Kg )', field: 'receivedKg', width: '8%', align: 'right' },
      { id: 'c3', label: 'ลงชื่อผู้รับ', field: 'receiverName', width: '7%', align: 'center' },
      { id: 'c4', label: 'จำนวนที่เบิก', subLabel: '( Kg )', field: 'issuedNewKg', width: '8%', align: 'right' },
      {
        id: 'c5',
        label: 'รายละเอียดงาน',
        field: 'workDetailGroup',
        width: '26%',
        subColumns: ['ผลิต', 'ล้างกรอง', 'จัดการตะกอน', 'โอนย้าย', 'อื่นๆ']
      },
      { id: 'c6', label: 'ลงชื่อผู้เบิก', field: 'requesterName', width: '9%', align: 'center' },
      { id: 'c7', label: 'ลงชื่อ\nผู้อนุมัติเบิก', field: 'approverName', width: '9%', align: 'center' },
      { id: 'c8', label: 'คงเหลือ', field: 'balanceNew', width: '10%', align: 'right' },
      { id: 'c9', label: 'หมายเหตุ', field: 'note', width: '14%', align: 'left' }
    ],
    signatures: [
      {
        roleLabel: 'ผู้รายงาน',
        name: 'ฐปกร',
        position: 'พนักงานผลิต/เดินระบบ',
        date: '1/11/2569'
      },
      {
        roleLabel: 'ผู้ตรวจสอบ',
        name: 'กฤษฎา',
        position: 'วิศวะกร/หนผ.',
        date: '1/11/2569'
      }
    ]
  };

  function loadTemplates() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [structuredClone(DEFAULT_TEMPLATE)];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return [structuredClone(DEFAULT_TEMPLATE)];
      }
      // Ensure built-in default always exists
      const hasDefault = parsed.some((t) => t.id === DEFAULT_TEMPLATE.id);
      if (!hasDefault) {
        parsed.unshift(structuredClone(DEFAULT_TEMPLATE));
      }
      return parsed;
    } catch (e) {
      return [structuredClone(DEFAULT_TEMPLATE)];
    }
  }

  function saveTemplates(templates) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
  }

  function formatNumber(val, decimals = 2) {
    if (val === null || val === undefined || val === '' || isNaN(val)) return '';
    return Number(val).toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function renderFormHtml(template, state, result) {
    const meta = state.meta;
    const rows = result.rows || [];
    const summary = result.summary || {};
    const cols = template.columns || [];

    const hasSubHeader = cols.some((c) => c.subLabel || (c.subColumns && c.subColumns.length > 0));

    // Build table header
    let theadRow1 = '';
    let theadRow2 = '';

    cols.forEach((col) => {
      if (col.field === 'workDetailGroup' && col.subColumns && col.subColumns.length > 0) {
        theadRow1 += `<th colspan="${col.subColumns.length}" style="width:${col.width || 'auto'}">${escapeHtml(col.label)}</th>`;
        col.subColumns.forEach((sc) => {
          theadRow2 += `<th class="sub-th">${escapeHtml(sc)}</th>`;
        });
      } else if (col.subLabel) {
        theadRow1 += `<th style="width:${col.width || 'auto'}">${escapeHtml(col.label)}</th>`;
        theadRow2 += `<th class="sub-th">${escapeHtml(col.subLabel)}</th>`;
      } else {
        theadRow1 += `<th ${hasSubHeader ? 'rowspan="2"' : ''} style="width:${col.width || 'auto'}">${escapeHtml(col.label).replace(/\n/g, '<br>')}</th>`;
      }
    });

    // Opening balance row
    let openingRowHtml = '';
    if (template.showOpeningRow) {
      let cells = '';
      cols.forEach((col) => {
        if (col.field === 'workDetailGroup' && col.subColumns) {
          col.subColumns.forEach(() => {
            cells += '<td></td>';
          });
        } else if (col.field === 'balanceNew') {
          cells += `<td class="num">${formatNumber(meta.openingBalance, 2)}</td>`;
        } else {
          cells += '<td></td>';
        }
      });
      openingRowHtml = `<tr class="opening-row">${cells}</tr>`;
    }

    // Data rows
    let bodyRowsHtml = '';
    rows.forEach((r) => {
      let cells = '';
      cols.forEach((col) => {
        if (col.field === 'workDetailGroup' && col.subColumns) {
          col.subColumns.forEach((sc) => {
            const mark = (r.workDetail || '') === sc ? '/' : '';
            cells += `<td class="center">${mark}</td>`;
          });
        } else {
          const alignClass = col.align === 'right' ? 'num' : col.align === 'center' ? 'center' : 'left';
          let val = '';
          switch (col.field) {
            case 'date':
              val = escapeHtml(r.date || '');
              break;
            case 'receivedKg':
              val = (parseFloat(r.receivedKg) || 0) > 0 ? formatNumber(r.receivedKg, 2) : '';
              break;
            case 'receiverName':
              val = escapeHtml(r.receiverName || '');
              break;
            case 'issuedNewKg':
              val = formatNumber(r.issuedNewKg, 2);
              break;
            case 'issuedOldKg':
              val = formatNumber(r.issuedOldKg, 2);
              break;
            case 'requesterName':
              val = escapeHtml(r.requesterName || '');
              break;
            case 'approverName':
              val = escapeHtml(r.approverName || '');
              break;
            case 'balanceNew':
              val = formatNumber(r.balanceNew, 2);
              break;
            case 'rawWater':
              val = formatNumber(r.rawWater, 0);
              break;
            case 'ppmNew':
              val = r.rawWater > 0 ? formatNumber(r.ppmNew, 2) : '0.00';
              break;
            case 'jarTest':
              val = r.jarTest ? formatNumber(r.jarTest, 0) : '';
              break;
            case 'status':
              val = escapeHtml(r.status || '');
              break;
            case 'docNo':
              val = escapeHtml(r.docNo || '');
              break;
            case 'note':
              val = escapeHtml(r.note || '');
              break;
            default:
              val = escapeHtml(col.staticText || '');
          }
          cells += `<td class="${alignClass}">${val}</td>`;
        }
      });
      bodyRowsHtml += `<tr>${cells}</tr>`;
    });

    // Total row
    let totalRowHtml = '';
    if (template.showTotalRow) {
      let cells = '';
      cols.forEach((col, idx) => {
        if (col.field === 'workDetailGroup' && col.subColumns) {
          col.subColumns.forEach(() => {
            cells += '<td></td>';
          });
        } else if (idx === 0) {
          cells += '<td class="center bold">รวม</td>';
        } else if (col.field === 'receivedKg') {
          cells += `<td class="num bold">${formatNumber(summary.totalReceived, 2)}</td>`;
        } else if (col.field === 'issuedNewKg') {
          cells += `<td class="num bold">${formatNumber(summary.totalIssuedNew, 2)}</td>`;
        } else if (col.field === 'issuedOldKg') {
          cells += `<td class="num bold">${formatNumber(summary.totalIssuedOld, 2)}</td>`;
        } else if (col.field === 'balanceNew') {
          cells += `<td class="num bold">${formatNumber(summary.endingBalanceNew, 2)}</td>`;
        } else if (col.field === 'rawWater') {
          cells += `<td class="num bold">${formatNumber(summary.totalWater, 0)}</td>`;
        } else if (col.field === 'ppmNew') {
          cells += `<td class="num bold">${formatNumber(summary.avgPpmNew, 2)}</td>`;
        } else {
          cells += '<td></td>';
        }
      });
      totalRowHtml = `<tr class="total-row">${cells}</tr>`;
    }

    // Signatures
    const sigs = template.signatures || [];
    const sigHtml = sigs
      .map(
        (sig) => `
      <div class="sig-block">
        <div class="sig-row">
          <span class="sig-prefix">ลงชื่อ</span>
          <span class="sig-line">${escapeHtml(sig.name || '')}</span>
          <span class="sig-role">${escapeHtml(sig.roleLabel || '')}</span>
        </div>
        <div class="sig-pos">${escapeHtml(sig.position || '')}</div>
        <div class="sig-row sig-date-row">
          <span class="sig-prefix">วันที่</span>
          <span class="sig-line">${escapeHtml(sig.date || '')}</span>
          <span class="sig-role"></span>
        </div>
      </div>
    `
      )
      .join('');

    return `
      <div class="a4-sheet ${template.orientation === 'landscape' ? 'landscape' : 'portrait'}">
        <div class="form-tagline">${escapeHtml(template.companyTagline || '')}</div>
        <table class="form-table">
          <thead>
            <tr class="title-banner" style="background-color: ${template.bannerBg || '#ffff00'}">
              <th colspan="${countLeafColumns(cols)}">${escapeHtml(template.formTitle || '')}</th>
            </tr>
            <tr class="meta-banner">
              <th colspan="${countLeafColumns(cols)}">
                พื้นที่กิจการ: ${escapeHtml(meta.siteName || '')}
                &nbsp;&nbsp;ชื่อสารเคมี: ${escapeHtml(meta.chemicalName || '')}
                &nbsp;&nbsp;ประจำเดือน: ${escapeHtml(meta.monthName || '')}
              </th>
            </tr>
            <tr class="col-header" style="background-color: ${template.headerBg || '#b7dee8'}">
              ${theadRow1}
            </tr>
            ${hasSubHeader ? `<tr class="col-header" style="background-color: ${template.headerBg || '#b7dee8'}">${theadRow2}</tr>` : ''}
          </thead>
          <tbody>
            ${openingRowHtml}
            ${bodyRowsHtml}
            ${totalRowHtml}
          </tbody>
        </table>
        <div class="sig-container">
          ${sigHtml}
        </div>
      </div>
    `;
  }

  function countLeafColumns(cols) {
    return cols.reduce((acc, c) => {
      if (c.field === 'workDetailGroup' && c.subColumns && c.subColumns.length > 0) {
        return acc + c.subColumns.length;
      }
      return acc + 1;
    }, 0);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  global.FormTemplateManager = {
    DEFAULT_TEMPLATE,
    AVAILABLE_FIELDS,
    loadTemplates,
    saveTemplates,
    renderFormHtml,
    formatNumber
  };
})(window);
