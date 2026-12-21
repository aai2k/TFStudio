import assert from 'node:assert/strict';
import test from 'node:test';
import { compactApiReference } from './compact-api-reference.mjs';

test('API examples keep source, assets, localized copy controls and heading links', () => {
  const example = (lang, code, assets = '') =>
    `<div class="expressive-code">${assets}<figure class="frame not-content"><pre data-language="${lang}"><code><span>highlighted</span></code></pre><div class="copy"><button title="复制" data-code="${code}"></button></div></figure></div>`;
  const assets = '<link rel="stylesheet" href="../../ec.css"><script type="module" src="../../ec.js"></script>';
  const heading = '<div class="sl-heading-wrapper level-h3"><h3 id="stack">stack</h3><a class="sl-anchor-link" href="#stack"><svg></svg></a></div>';
  const js = example('js', 'if (i < 3)\x7f  design.stack(&quot;H L&quot;);', assets);
  const python = example('python', 'print(&#x27;</code>&#x27;)');
  const out = compactApiReference(`<body>${heading}${js}${python}</body>`);

  assert.ok(out.includes(assets));
  assert.ok(out.includes('<h3 id="stack"><a href="#stack">stack</a></h3>'));
  assert.ok(out.includes('<pre data-language="js"><code>if (i &lt; 3)\n  design.stack("H L");</code></pre>'));
  assert.ok(out.includes(`<pre data-language="python"><code>print('&lt;/code>')</code></pre>`));
  assert.equal(out.match(/title="复制"/g).length, 1);
  assert.doesNotMatch(out, /highlighted|data-code=/);
  assert.equal(compactApiReference(out), out);
});
