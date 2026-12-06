const comparable = value => String(value ?? '').replace(/\s+/gu, '');
const spaces = value => value.replaceAll('\u00a0', ' ');
const cellKey = ({ tableIndex, rowIndex, colIndex, cellParaIndex }) => `${tableIndex}:${rowIndex}:${colIndex}:${cellParaIndex}`;

function nextColumn(occupied, row, column) {
  while ((occupied.get(column) ?? -1) >= row) column++;
  return column;
}

function spanCell(occupied, row, column, colspan, rowspan) {
  for (let offset = 0; offset < colspan; offset++) occupied.set(column + offset, row + rowspan - 1);
}

function matchedParagraphs(entries, paragraphs) {
  const sourceIds = new Map();
  for (const paragraph of paragraphs) {
    if (paragraph.paraId) sourceIds.set(paragraph.paraId, sourceIds.has(paragraph.paraId) ? null : paragraph);
  }
  const sourceCells = new Map(paragraphs.filter(item => item.cell).map(item => [cellKey(item.cell), item]));
  const entriesBody = entries.filter(item => !item.cell && comparable(item.text));
  const sourceBody = paragraphs.filter(item => !item.cell && comparable(item.text));
  const bodyOrder = new Map();
  // The fallback is valid only if the two body sequences agree as a whole. Never
  // search the document for the selected substring or advance past ambiguities.
  if (entriesBody.length === sourceBody.length && entriesBody.every((item, index) =>
    comparable(item.text) === comparable(sourceBody[index].text) &&
    (!item.paraId || !sourceBody[index].paraId || item.paraId === sourceBody[index].paraId))) {
    entriesBody.forEach((item, index) => bodyOrder.set(item, sourceBody[index]));
  }
  return entries.flatMap(entry => {
    const byId = sourceIds.get(entry.paraId);
    const byCell = entry.cell ? sourceCells.get(cellKey(entry.cell)) : null;
    const paragraph = byId ?? byCell ?? bodyOrder.get(entry);
    if (!paragraph || Boolean(paragraph.cell) !== Boolean(entry.cell) ||
        (entry.paraId && paragraph.paraId && entry.paraId !== paragraph.paraId) ||
        comparable(paragraph.text) !== comparable(entry.text)) return [];
    return [{ ...entry, paragraph }];
  });
}

export function wordPositions(documentNode, paragraphs) {
  const entries = [];
  let nextTable = 0;
  function visit(parent, parentOffset, cell) {
    parent?.forEach((node, position) => {
      const offset = position + parentOffset;
      if (node.type.name === 'table') {
        const tableIndex = nextTable++;
        const occupied = new Map();
        node.forEach((row, rowOffset, rowIndex) => {
          let colIndex = row.attrs.tableRowProperties?.gridBefore ?? 0;
          row.forEach((child, cellOffset) => {
            const property = child.attrs.tableCellProperties;
            const colspan = child.attrs.colspan || 1;
            if (child.attrs.__placeholder || property?.vMerge === 'continue') {
              colIndex += colspan;
              return;
            }
            colIndex = nextColumn(occupied, rowIndex, colIndex);
            spanCell(occupied, rowIndex, colIndex, colspan, child.attrs.rowspan || 1);
            visit(child, offset + rowOffset + cellOffset + 3, { tableIndex, rowIndex, colIndex, cellParaIndex: 0 });
            colIndex += colspan;
          });
        });
      } else if (node.isTextblock) {
        const cellPosition = cell ? { ...cell, cellParaIndex: cell.cellParaIndex++ } : undefined;
        const content = node.textBetween(0, node.content.size, '', leaf => leaf.type.name === 'hardBreak' ? '\n' : '');
        entries.push({ first: offset + 1, last: offset + node.nodeSize - 1, text: content,
          paraId: node.attrs.paraId, cell: cellPosition });
      } else if (!node.isLeaf) visit(node, offset + 1, cell);
    });
  }
  visit(documentNode, 0);
  return matchedParagraphs(entries, paragraphs);
}

export function mapWordFallback(root, paragraphs) {
  const tableMap = new Map();
  const tables = [...root.querySelectorAll('section > article table')];
  tables.forEach((table, tableIndex) => {
    const occupied = new Map();
    [...table.rows].forEach((row, rowIndex) => {
      let column = 0;
      for (const cell of row.cells) {
        column = nextColumn(occupied, rowIndex, column);
        spanCell(occupied, rowIndex, column, cell.colSpan, cell.rowSpan);
        tableMap.set(cell, { tableIndex, rowIndex, colIndex: column, cellParaIndex: 0 });
        column += cell.colSpan;
      }
    });
  });
  const entries = [...root.querySelectorAll('section > article p')].map(element => {
    const cell = tableMap.get(element.closest('td, th'));
    const content = element.cloneNode(true);
    for (const unrelated of content.querySelectorAll('del, svg')) unrelated.remove();
    return { element, text: content.textContent, cell: cell ? { ...cell, cellParaIndex: cell.cellParaIndex++ } : undefined };
  });
  for (const { element, paragraph } of matchedParagraphs(entries, paragraphs)) {
    element.dataset.canvasParagraph = paragraph.index;
  }
}

export function mappedInterval(paragraph, text, expected) {
  if (!paragraph || !text.trim()) return null;
  const source = spaces(paragraph.text);
  const requested = spaces(text);
  if (Number.isInteger(expected) && source.startsWith(requested, expected)) {
    return { index: paragraph.index, start: expected, end: expected + text.length };
  }
  const start = source.indexOf(requested);
  if (start < 0 || source.indexOf(requested, start + 1) >= 0) return null;
  return { index: paragraph.index, start, end: start + text.length };
}

export function wordRangeAnchor(paragraph, { start, end }) {
  return { index: paragraph.index, start: [...paragraph.text.slice(0, start)].length,
    text: paragraph.text.slice(start, end), ...(paragraph.cell ? { cell: paragraph.cell } : {}) };
}
