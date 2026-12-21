// The two API pages have around a thousand examples each. Keep the source in
// plain HTML and share one localized Expressive Code frame and copy button.
export function compactApiReference(html) {
  let template = '';
  const example = /<div class="expressive-code">((?:<link [^>]+><script [^>]+><\/script>)?)(<figure class="frame not-content">.*?<\/figure><\/div>)/gs;
  const compact = html.replace(example, (block, assets, figure) => {
    const pre = figure.match(/<pre data-language="(\w+)">.*?<\/pre>/s);
    const copy = figure.match(/ data-code="([^"]*)"/);
    if (!pre || !copy) return block;

    if (!template) {
      const frame = figure.replace(pre[0], '<pre></pre>').replace(copy[0], '');
      template = `<template id="api-frame"><div class="expressive-code">${frame}</template>`;
    }
    // The copy button stores escaped source with DEL as its line separator.
    const code = copy[1].replaceAll('<', '&lt;').replaceAll('\x7f', '\n').replaceAll('&#x27;', "'").replaceAll('&quot;', '"');
    return `${assets}<pre data-language="${pre[1]}"><code>${code}</code></pre>`;
  });
  if (!template) return html;

  return compact
    // Link headings directly instead of repeating an SVG next to every method.
    .replace(/<div class="sl-heading-wrapper level-h(\d)"><h\1 id="([^"]+)">(.*?)<\/h\1><a class="sl-anchor-link" href="#\2">.*?<\/a><\/div>/g,
      '<h$1 id="$2"><a href="#$2">$3</a></h$1>')
    .replaceAll('<code dir="auto">', '<code>')
    // Each list already sets the depth inherited by its children.
    .replace(/(<(?:li|a|span)(?: href="[^"]*")?) style="--depth: \d+;"/g, '$1')
    .replace('</head>', `<style>
  .expressive-code pre > code { padding-inline: var(--ec-codePadInl) }
  .sl-markdown-content :is(h2,h3,h4) > a:not(:hover) { text-decoration: none }
</style></head>`)
    .replace('</body>', `${template}
<script>
  for (const pre of document.querySelectorAll('.sl-markdown-content > pre[data-language]')) {
    const frame = document.getElementById('api-frame').content.cloneNode(true);
    const slot = frame.querySelector('pre');
    frame.querySelector('button').dataset.code = pre.textContent;
    pre.replaceWith(frame);
    slot.replaceWith(pre);
  }
</script></body>`);
}
