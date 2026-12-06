import { createUniver, LocaleType, mergeLocales } from '@univerjs/presets';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import locale from '@univerjs/preset-sheets-core/locales/zh-CN';
import '@univerjs/preset-sheets-core/lib/index.css';

function columnIndex(address) {
  let column = 0;
  for (const letter of address.replace(/\d+$/, '')) column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

export function mountWorkbook({ element, sheet, zoom, dark, onCell }) {
  const cells = {};
  let rowCount = 22;
  let columnCount = 8;
  for (const row of sheet.rows || []) {
    cells[row.index - 1] = {};
    rowCount = Math.max(rowCount, row.index + 4);
    for (const cell of row.cells) {
      const index = columnIndex(cell.cell);
      columnCount = Math.max(columnCount, index + 3);
      const style = {};
      if (cell.bold) style.bl = 1;
      if (/^#[a-f\d]{6}$/i.test(cell.fill)) style.bg = { rgb: cell.fill };
      const alignment = { left: 1, center: 2, right: 3 }[cell.align];
      if (alignment) style.ht = alignment;
      cells[row.index - 1][index] = { v: cell.text, s: style };
    }
  }
  const { univer, univerAPI } = createUniver({
    locale: LocaleType.ZH_CN,
    locales: { [LocaleType.ZH_CN]: mergeLocales(locale) },
    darkMode: dark,
    presets: [UniverSheetsCorePreset({
      container: element, header: false, toolbar: false, formulaBar: false, footer: false,
      contextMenu: false, disableAutoFocus: true,
    })],
  });
  let scheduled;
  try {
    const workbook = univerAPI.createWorkbook({
      id: 'scholar-canvas-workbook', name: sheet.name, sheetOrder: ['main'],
      sheets: { main: { id: 'main', name: sheet.name, rowCount, columnCount, cellData: cells, zoomRatio: zoom } },
    });
    workbook.setEditable(false);
    const controller = new AbortController();
    const select = (event) => {
      const box = element.getBoundingClientRect();
      if (event.type === 'pointerup' && (!event.target.closest('canvas') || event.clientX <= box.left + 36 || event.clientY <= box.top + 20)) return;
      const x = event.type === 'pointerup' ? event.clientX : box.left + 60;
      const y = event.type === 'pointerup' ? event.clientY : box.top + 45;
      cancelAnimationFrame(scheduled);
      scheduled = requestAnimationFrame(() => {
        const active = workbook.getActiveRange();
        if (active) onCell(active.getRow(), active.getColumn(), new DOMRect(x, y, 1, 1));
      });
    };
    element.addEventListener('pointerup', select, { signal: controller.signal });
    element.addEventListener('keydown', (event) => { if (event.key === 'Enter') select(event); }, { signal: controller.signal });
    return () => { controller.abort(); cancelAnimationFrame(scheduled); univer.dispose(); };
  } catch (error) {
    univer.dispose();
    throw error;
  }
}
