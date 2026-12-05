const { CFB, utils } = require('xlsx');
const path = require('node:path').posix;

function markImportRow(bytes, row) {
  const zip = CFB.read(bytes, {type: 'buffer'});
  const entry = name => {
    const index = zip.FullPaths.findIndex(value => value.slice(value.indexOf('/') + 1) === name);
    if (index < 0) throw new Error('无法找到工作簿组件：' + name);
    return zip.FileIndex[index];
  };
  const read = name => Buffer.from(entry(name).content).toString('utf8');
  const write = (name, xml) => {
    const file = entry(name);
    file.content = Buffer.from(xml, 'utf8');
    file.size = file.content.length;
  };
  const attr = (tag, name) => tag.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1];
  const sheet = [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)]
    .map(match => match[0]).find(tag => attr(tag, 'name') === '客户名单');
  const relationship = [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)]
    .map(match => match[0]).find(tag => sheet && attr(tag, 'Id') === attr(sheet, 'r:id'));
  const target = relationship && attr(relationship, 'Target');
  if (!target) throw new Error('无法定位客户名单工作表。');
  const sheetPath = target.startsWith('/') ? target.slice(1) : path.join('xl', target);

  let styles = read('xl/styles.xml');
  function includeStyle(section, child, fragment) {
    const pattern = new RegExp('(<'+section+'\\b[^>]*>)([\\s\\S]*?)(</'+section+'>)');
    const parts = styles.match(pattern);
    if (!parts) throw new Error('无法读取 Excel 样式。');
    const previous = parts[2].indexOf(fragment);
    const count = xml => [...xml.matchAll(new RegExp('<'+child+'(?=[\\s/>])', 'g'))].length;
    if (previous >= 0) return count(parts[2].slice(0, previous));
    const index = count(parts[2]);
    styles = styles.replace(pattern, (_, open, body, close) =>
      open.replace(/\bcount="\d+"/, 'count="' + (index + 1) + '"') + body + fragment + close);
    return index;
  }
  // Use a dedicated fill so only markers written by this feature are cleared.
  const fill = includeStyle('fills', 'fill', '<fill><patternFill patternType="solid"><fgColor rgb="FFFE0001"/><bgColor indexed="64"/></patternFill></fill>');
  const style = includeStyle('cellXfs', 'xf', '<xf numFmtId="0" fontId="0" fillId="' + fill + '" borderId="0" xfId="0" applyFill="1"/>');
  const cell = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
  const sheetXml = read(sheetPath).replace(cell, xml => {
    const opening = xml.slice(0, xml.indexOf('>') + 1);
    return /^D[0-9]+$/.test(attr(opening, 'r') || '') && attr(opening, 's') === String(style) &&
      !/<(?:v|f|is)\b/.test(xml) ? '' : xml;
  });
  const marker = '<c r="D' + row + '" s="' + style + '"/>';
  let found = false;
  const updated = sheetXml.replace(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, xml => {
    if (attr(xml.slice(0, xml.indexOf('>') + 1), 'r') !== String(row)) return xml;
    found = true;
    let inserted = false;
    const result = xml.replace(cell, current => {
      const address = attr(current.slice(0, current.indexOf('>') + 1), 'r') || '';
      if (address === 'D' + row) {
        if (/<(?:v|f|is)\b/.test(current)) throw new Error('D' + row + ' 已有内容，无法标记。');
        inserted = true;
        return marker;
      }
      if (!inserted && !/^[ABC]\d+$/.test(address)) {
        inserted = true;
        return marker + current;
      }
      return current;
    });
    return inserted ? result : result.replace('</row>', marker + '</row>');
  });
  if (!found) throw new Error('找不到本次最后导入的客户行。');
  write('xl/styles.xml', styles);
  write(sheetPath, updated.replace(/<dimension\b[^>]*>/, tag => {
    const reference = attr(tag, 'ref');
    if (!reference) return tag;
    const range = utils.decode_range(reference);
    range.e.c = Math.max(range.e.c, 3);
    return tag.replace('ref="' + reference + '"', 'ref="' + utils.encode_range(range) + '"');
  }));
  return CFB.write(zip, {type: 'buffer', fileType: 'zip', compression: true});
}

module.exports = { markImportRow };
