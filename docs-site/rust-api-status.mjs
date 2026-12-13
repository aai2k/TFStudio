import { readFileSync, writeFileSync } from 'node:fs';

const routes = new URL('../app/src-tauri/src/automation/routes.rs', import.meta.url);
const start = '<!-- rust-api-status:start -->';
const end = '<!-- rust-api-status:end -->';

const categories = {
  Design: ['Design files and layer edits', '设计文件和膜层编辑'],
  DesignEdit: ['Design files and layer edits', '设计文件和膜层编辑'],
  Environments: ['Environments', '环境'],
  Optics: ['Materials and spectra', '材料和光谱'],
  OpticalReports: ['Optical analysis', '光学分析'],
  Appearance: ['Appearance Simulator', '外观模拟器'],
  AnalysisReports: ['Spectral, stack and pulse reports', '光谱、膜系和脉冲报告'],
  Scoring: ['Merit and specification', '评价函数与技术指标'],
  Production: ['Monitoring, process and film analysis', '监控、工艺与薄膜分析'],
  SynthesisEdit: ['Needle placement', '针层位置'],
  EdgeFilter: ['Edge filters', '边缘滤光片'],
  Coatings: ['Coating files', '镀膜文件'],
  Measured: ['Measured curves', '实测曲线'],
  MeasuredDifference: ['Measured curves', '实测曲线'],
  MeasurementReaders: ['Measured curves', '实测曲线'],
  BatchMeasurements: ['Batch measurements and film characterization', '批量测量与薄膜表征'],
  MeasurementFit: ['Batch measurements and film characterization', '批量测量与薄膜表征'],
  RunHooks: ['Refinement, synthesis and tolerancing', '优化、综合与容差分析'],
  Refine: ['Refinement, synthesis and tolerancing', '优化、综合与容差分析'],
  Synthesize: ['Refinement, synthesis and tolerancing', '优化、综合与容差分析'],
  Tolerancing: ['Refinement, synthesis and tolerancing', '优化、综合与容差分析'],
  ToleranceDesign: ['Refinement, synthesis and tolerancing', '优化、综合与容差分析'],
};

function readCalls() {
  const source = readFileSync(routes, 'utf8');
  const body = source.match(/^pub\(super\) const CALLS: &\[\(&str, Route\)\] = &\[\r?\n([\s\S]*?)^\];/m)?.[1];
  if (!body) throw new Error('Cannot read the Rust automation route list');
  const calls = new Map();
  for (const line of body.trim().split(/\r?\n/)) {
    const match = line.trim().match(/^\("([\w]+)", (\w+)\),$/);
    if (!match || !categories[match[2]] || calls.has(match[1])) {
      throw new Error(`Invalid or duplicate Rust automation route ${line}`);
    }
    calls.set(match[1], categories[match[2]]);
  }
  return calls;
}

const introductions = [
  `## Rust automation availability

The Rust application advertises these calls over \`--api\`. The list is generated from the same routes the executable uses. Use the existing [Python client](/automation/python/) with the Rust executable.

The detailed signatures below are generated from the JavaScript and Python client sources. Run the examples in the [Script Console](/automation/script-console/) or with standalone Python. The [AI Agents](/automation/ai-agents/) guide covers MCP and opt-in access to the desktop.

| Area | Calls in the Rust app |
| --- | --- |`,
  `## Rust 版自动化支持范围

下表由 Rust 应用实际使用的路由生成，列出通过 \`--api\` 提供的调用。现有 [Python 客户端](/zh/automation/python/) 可连接 Rust 可执行文件。

下方的详细签名由 JavaScript 和 Python 客户端源码生成。可在[脚本控制台](/zh/automation/script-console/)或独立的 Python 程序中运行示例。MCP 和桌面访问的设置见 [AI 智能体](/zh/automation/ai-agents/)。

| 功能 | Rust 版调用 |
| --- | --- |`,
];

const limits = [
  'Merit supports photometric cone averaging, measured rows, PPEF and signed film force. Refinement and synthesis score enabled environments from a shared recipe, including temperature changes and material substitutions. Coned synthesis can follow a different numerical trajectory from the legacy app.',
  '评价函数支持实测曲线、PPEF、光谱的光锥平均，以及带符号的薄膜力。膜厚优化和综合使用同一膜层方案，在各启用环境中评分，并考虑温度变化和材料替换。在光锥照明下，综合过程的数值轨迹可能与旧版不同。',
];

function section(calls, language) {
  const grouped = new Map();
  for (const [name, category] of calls) {
    const label = category[language];
    const names = grouped.get(label) ?? [];
    names.push(`\`${name}\``);
    grouped.set(label, names);
  }
  const rows = [...grouped].map(([label, names]) => `| ${label} | ${names.join(', ')} |`);
  return [start, '', introductions[language], ...rows, '', limits[language], '', end].join('\n');
}

function replaceSection(source, generated) {
  const opening = source.indexOf(start);
  const closing = source.indexOf(end);
  if (opening >= 0 && closing > opening) {
    return source.slice(0, opening) + generated + source.slice(closing + end.length);
  }
  if (opening >= 0 || closing >= 0) throw new Error('Invalid Rust API status markers');
  const frontmatter = source.match(/^---\n[\s\S]*?\n---\n/)?.[0];
  if (!frontmatter) throw new Error('Missing API reference frontmatter');
  return `${frontmatter}\n${generated}\n${source.slice(frontmatter.length)}`;
}

const calls = readCalls();
for (const [language, locale] of ['', 'zh/'].entries()) {
  const path = new URL(`./src/content/docs/${locale}automation/api-reference.md`, import.meta.url);
  const original = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  const updated = replaceSection(original, section(calls, language));
  if (original === updated) continue;
  if (process.argv.includes('--check')) {
    console.error(`${path.pathname} has stale Rust automation availability. Run npm run api:generate.`);
    process.exitCode = 1;
  } else {
    writeFileSync(path, updated);
  }
}
