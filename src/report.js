export function report(result, colour = false) {
  const lines = [];
  const finding = ({ severity, code, message }) => {
    const label = colour ? `\u001b[${{ error: 31, warning: 33, info: 36 }[severity]}m${severity}\u001b[0m` : severity;
    lines.push(`    ${label} [${code}] ${message}`);
  };
  for (const page of result.pages) {
    lines.push(page.url);
    page.findings.forEach(finding);
    for (const item of page.items) {
      lines.push(`  ${item.types.join(', ')} (JSON-LD block ${item.block}, HTML line ${item.line})`);
      if (!item.findings.length) lines.push('    No findings.');
      item.findings.forEach(finding);
    }
  }
  for (const page of result.skipped) lines.push(`Skipped ${page.url}: ${page.reason}`);
  result.findings.forEach(finding);
  for (const notice of result.notices) lines.push(`Notice: ${notice}`);
  const s = result.summary;
  lines.push('', `Site summary: ${s.pagesChecked} pages checked; ${s.pagesSkipped} skipped; ${s.pagesWithStructuredData} with structured data.`,
    `Items by type: ${Object.entries(s.itemsByType).map(([type, count]) => `${type} ${count}`).join(', ') || 'none'}.`,
    `${s.errors} errors; ${s.warnings} warnings; ${s.info} info notes.`,
    `Top codes: ${s.commonCodes.map(({ code, count }) => `${code} ${count}`).join(', ') || 'none'}.`);
  return lines.join('\n') + '\n';
}
