// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { satteri } from '@astrojs/markdown-satteri';
import katex from 'katex';
import { offlineScreenshots } from './offline-screenshots.mjs';

// Formulas are written in LaTeX, $...$ inline and $$...$$ on their own lines,
// and rendered to HTML by KaTeX at build time. A formula KaTeX cannot parse
// fails the build.
const katexMath = {
  name: 'katex-math',
  math(node, ctx) {
    ctx.replaceNode(node, { type: 'html', value: katex.renderToString(node.value, { displayMode: true, throwOnError: true }) });
  },
  inlineMath(node, ctx) {
    ctx.replaceNode(node, { type: 'html', value: katex.renderToString(node.value, { displayMode: false, throwOnError: true }) });
  },
};

// Generate directory routes. The build script makes asset paths relative
// after Astro writes the static site.
export default defineConfig({
  site: 'https://docs.tfstudio.xyz',
  base: '/',
  trailingSlash: 'always',
  vite: { resolve: { dedupe: ['react', 'react-dom'] } },
  markdown: {
    processor: satteri({ features: { math: true }, mdastPlugins: [katexMath] }),
  },
  integrations: [
    // Rewrite the desktop copy before Starlight indexes image URLs for Pagefind.
    process.env.TAURI_ENV_PLATFORM && offlineScreenshots,
    starlight({
      title: 'TFStudio Docs',
      description: 'Optical thin-film coating design — reference manual',
      // The ICO is the primary icon. The head links also provide the PNG.
      favicon: '/favicon.ico',
      head: [
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', href: '/favicon.png', sizes: '180x180' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/favicon.png' } },
        // Link previews. Starlight sets a large-image Twitter card but no image.
        // The URL is absolute on purpose: rebase-dist.mjs rewrites every
        // content="/..." to a relative path, which link previews cannot fetch.
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://tfstudio.xyz/assets/shot-main-window.png?v=1.6.1' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://tfstudio.xyz/assets/shot-main-window.png?v=1.6.1' } },
      ],
      // Header link back to the source repository.
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/aai2k/TFStudio' },
      ],
      customCss: ['katex/dist/katex.min.css', './src/styles/tfstudio.css'],
      components: {
        // Custom title that prepends the in-app ribbon icon when the page
        // frontmatter sets `ribbonIcon: <toolId>` (see ribbon-icons.js).
        PageTitle: './src/components/PageTitle.astro',
      },
      // English + Chinese. The auto-generated RU pages were removed
      // (2026-06-07) — they'll be re-authored by hand later. Re-add a `ru`
      // locale here and `src/content/docs/ru/**` pages to restore the switcher.
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        zh: { label: '中文', lang: 'zh-CN' },
      },
      // The tool groups below mirror the app's ribbon (see the ribbon
      // definition in src/components/Toolbar.js): same groups, same order,
      // and the Tolerance and Needle ribbon dropdowns appear as nested
      // sub-groups. Page URLs are independent of this grouping and are kept
      // stable, so a tool can move between groups without breaking a link.
      //
      // Every group and item carries `translations` for the zh-CN locale;
      // slugs and internal links stay unprefixed — Starlight injects the
      // locale prefix automatically when rendering each language.
      sidebar: [
        {
          label: 'Getting Started',
          translations: { 'zh-CN': '入门' },
          items: [
            { label: 'Welcome', translations: { 'zh-CN': '欢迎' }, slug: 'index' },
            { label: 'Surface & Evaluation Modes', translations: { 'zh-CN': '表面与评价模式' }, slug: 'design/evaluation-modes' },
          ],
        },
        {
          label: 'Edit',
          translations: { 'zh-CN': '编辑' },
          items: [
            { label: 'History', translations: { 'zh-CN': '历史记录' }, slug: 'design/history' },
          ],
        },
        {
          label: 'Design',
          translations: { 'zh-CN': '设计' },
          items: [
            { label: 'Design Editor',   translations: { 'zh-CN': '设计编辑器' }, slug: 'design/design-editor' },
            { label: 'Environments',    translations: { 'zh-CN': '环境' },       slug: 'design/environments' },
            { label: 'Material Editor', translations: { 'zh-CN': '材料编辑器' }, slug: 'design/material-editor' },
            { label: 'Coating Library', translations: { 'zh-CN': '镀膜库' },     slug: 'design/coating-library' },
            { label: 'Specification',   translations: { 'zh-CN': '技术规格' },   slug: 'design/specification' },
            { label: 'Stack Formula',   translations: { 'zh-CN': '膜系公式' },   slug: 'design/stack-formula' },
            { label: 'Edge Filter',     translations: { 'zh-CN': '边缘滤光片' }, slug: 'design/edge-filter' },
          ],
        },
        {
          label: 'Analysis',
          translations: { 'zh-CN': '分析' },
          items: [
            { label: 'Optical Evaluation', translations: { 'zh-CN': '光学评价' },   slug: 'analysis/optical-evaluation' },
            { label: 'Wavelength vs Angle', translations: { 'zh-CN': '波长与角度' }, slug: 'analysis/wavelength-angle-map' },
            { label: 'Color Evaluation',   translations: { 'zh-CN': '颜色评价' },   slug: 'analysis/color-evaluation' },
            { label: 'Appearance Simulator', translations: { 'zh-CN': '外观模拟器' },   slug: 'analysis/coating-appearance' },
            { label: 'Admittance Diagram', translations: { 'zh-CN': '导纳图' },     slug: 'analysis/admittance' },
            { label: 'Electric Field',     translations: { 'zh-CN': '电场' },       slug: 'analysis/efield' },
            { label: 'Electric Field Map', translations: { 'zh-CN': '电场分布图' }, slug: 'analysis/efield-map' },
            { label: 'Ellipsometry',       translations: { 'zh-CN': '椭偏仪' },     slug: 'analysis/ellipsometry' },
            { label: 'GD / GDD',           slug: 'analysis/gd-gdd' },
            { label: 'Pulse Analysis',     translations: { 'zh-CN': '脉冲分析' },   slug: 'analysis/pulse-analysis' },
            { label: 'Material Dispersion', translations: { 'zh-CN': '材料色散' },  slug: 'analysis/material-dispersion' },
            { label: 'RI Profile',         translations: { 'zh-CN': '折射率分布' }, slug: 'analysis/refractive-index-profile' },
            { label: 'Layer Thicknesses',  translations: { 'zh-CN': '膜层厚度' },   slug: 'analysis/layer-thicknesses' },
            { label: 'Integral Values',    translations: { 'zh-CN': '积分值' },     slug: 'analysis/integral-values' },
            {
              label: 'Tolerance',
              translations: { 'zh-CN': '公差分析' },
              collapsed: true,
              items: [
                { label: 'Monte Carlo',            translations: { 'zh-CN': '蒙特卡洛' },      slug: 'analysis/error-analysis' },
                { label: 'Layer Sensitivity',      translations: { 'zh-CN': '层灵敏度' },      slug: 'analysis/layer-sensitivity' },
                { label: 'Turning-Point Monitoring Sensitivity', translations: { 'zh-CN': '极值监控灵敏度' }, slug: 'analysis/turning-point-monitoring-sensitivity' },
                { label: 'Inhomogeneities',        translations: { 'zh-CN': '非均匀性' },      slug: 'analysis/inhomogeneities' },
                { label: 'Systematic Deviations',  translations: { 'zh-CN': '系统偏差' },      slug: 'analysis/systematic-deviations' },
                { label: 'Roughness / Scattering', translations: { 'zh-CN': '粗糙度 / 散射' }, slug: 'analysis/roughness-scattering' },
                { label: 'Stress',                 translations: { 'zh-CN': '应力' },         slug: 'analysis/stress' },
              ],
            },
            {
              label: 'Miscellaneous',
              translations: { 'zh-CN': '其他' },
              items: [
                { label: 'Antireflection Limit', translations: { 'zh-CN': '减反射极限' }, slug: 'analysis/antireflection-limit' },
                { label: 'Tilted Admittances', translations: { 'zh-CN': '斜入射导纳' }, slug: 'analysis/tilted-admittances' },
              ],
            },
            { label: 'Plot Engine', translations: { 'zh-CN': '绘图引擎' }, slug: 'analysis/plot-engine' },
          ],
        },
        {
          label: 'Optimization',
          translations: { 'zh-CN': '优化' },
          items: [
            { label: 'Merit Function Editor', translations: { 'zh-CN': '评价函数编辑器' }, slug: 'design/merit-function-editor' },
            { label: 'Operand Reference',     translations: { 'zh-CN': '操作数参考' },     slug: 'design/operands' },
            { label: 'Refinement',            translations: { 'zh-CN': '精炼' },           slug: 'synthesis/refinement' },
            {
              label: 'Needle',
              translations: { 'zh-CN': '针法' },
              collapsed: true,
              items: [
                { label: 'Automatic', translations: { 'zh-CN': '自动' }, link: '/synthesis/needle/#needle-automatic' },
                { label: 'Manual',    translations: { 'zh-CN': '手动' }, link: '/synthesis/needle/#needle-manual' },
              ],
            },
            { label: 'Gradual Evolution',    translations: { 'zh-CN': '渐进演化' },   slug: 'synthesis/gradual-evolution' },
            { label: 'Structural Optimizer', translations: { 'zh-CN': '结构优化器' }, slug: 'synthesis/structural-optimizer' },
            { label: 'Variator',             translations: { 'zh-CN': '变化器' },     slug: 'design/variator' },
            { label: 'Design Cleaner',       translations: { 'zh-CN': '设计清理器' }, slug: 'synthesis/design-cleaner' },
            { label: 'Filter Design',        translations: { 'zh-CN': '滤光片设计' }, slug: 'synthesis/wdm-wizard' },
            { label: 'Optimization Methods', translations: { 'zh-CN': '优化方法' },   slug: 'synthesis/optimization-methods' },
          ],
        },
        {
          label: 'Simulation',
          translations: { 'zh-CN': '仿真' },
          items: [
            { label: 'BBM Simulator',  translations: { 'zh-CN': 'BBM 仿真器' }, slug: 'simulation/bbm-simulator' },
            { label: 'Mono Simulator', translations: { 'zh-CN': '单色仿真器' }, slug: 'simulation/mono-simulator' },
            { label: 'Monitor Worksheet', translations: { 'zh-CN': '监控工作表' }, slug: 'simulation/monitor-worksheet' },
          ],
        },
        {
          label: 'Data Exchange',
          translations: { 'zh-CN': '数据交换' },
          items: [
            { label: 'Measured Spectra', translations: { 'zh-CN': '实测光谱' },   slug: 'data-exchange/measured-spectra' },
            { label: 'Measured Ellipsometry', translations: { 'zh-CN': '实测椭偏' }, slug: 'data-exchange/measured-ellipsometry' },
            { label: 'n,k Characterization', translations: { 'zh-CN': 'n,k 表征' }, slug: 'data-exchange/nk-characterization' },
            { label: 'Batch Measurements', translations: { 'zh-CN': '批量测量' }, slug: 'data-exchange/batch-measurements' },
            { label: 'Spectrum File Formats', translations: { 'zh-CN': '光谱文件格式' }, slug: 'data-exchange/spectrum-file-formats' },
            { label: 'Zemax Coatings',   translations: { 'zh-CN': 'Zemax 膜层' }, slug: 'data-exchange/zemax-coatings' },
            { label: 'CODE V Coatings',  translations: { 'zh-CN': 'CODE V 膜层' }, slug: 'data-exchange/codev-coatings' },
            { label: 'Design Import',    translations: { 'zh-CN': '设计导入' },   slug: 'data-exchange/design-import' },
            { label: 'Process Exporter', translations: { 'zh-CN': '工艺导出' },   slug: 'simulation/process-simulator' },
          ],
        },
        {
          label: 'Automation',
          translations: { 'zh-CN': '自动化' },
          items: [
            { label: 'Script Console', translations: { 'zh-CN': '脚本控制台' }, slug: 'automation/script-console' },
            { label: 'Python', translations: { 'zh-CN': 'Python' }, slug: 'automation/python' },
            { label: 'API Reference', translations: { 'zh-CN': 'API 参考' }, slug: 'automation/api-reference' },
            { label: 'AI Agents (MCP)', translations: { 'zh-CN': 'AI 助手（MCP）' }, slug: 'automation/ai-agents' },
          ],
        },
        {
          label: 'Information',
          translations: { 'zh-CN': '信息' },
          items: [
            { label: 'Report', translations: { 'zh-CN': '报告' }, slug: 'data-exchange/report-generator' },
          ],
        },
        {
          label: 'Project',
          translations: { 'zh-CN': '项目' },
          items: [
            { label: 'TFStudio website', translations: { 'zh-CN': 'TFStudio 网站' }, link: 'https://tfstudio.xyz/' },
            { label: 'Build from source', translations: { 'zh-CN': '从源码构建' }, link: 'https://github.com/aai2k/TFStudio#build-from-source' },
          ],
        },
      ],
    }),
  ],
});
