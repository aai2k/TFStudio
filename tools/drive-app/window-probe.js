// Loaded only in the temporary desktop build. All coordinates are relative to the WebView.
(() => {
    localStorage.setItem('tfstudio-welcome-seen', '1');
    const open = window.open.bind(window);
    let child, requested;
    window.open = (url, target, features) => {
        const view = open(url, target, features);
        if (target?.startsWith('tfstudio-float-')) {
            child = view;
            requested = features;
        }
        return view;
    };

    const query = selector => document.querySelector(selector);
    const tool = '[data-tutorial-tool="optical-eval"]';
    const cell = 'tbody td:nth-child(2)';
    function box(element) {
        if (!element) return null;
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
    }
    function tab(title) {
        return query('[data-tabidx] [data-title="' + title + '"]')?.closest('[data-tabidx]');
    }

    // Sample every displayed frame during a design switch, including the pending result.
    let change;
    document.addEventListener('click', event => {
        const pane = query(tool);
        if (!event.target.closest('[data-tour="explorer"] [draggable=true]') || !pane?.querySelector(cell)) return;
        const canvas = pane.querySelector('canvas');
        const start = performance.now();
        const sample = change = { frames: 0, blanks: 0, replaced: false };
        function frame() {
            const current = query(tool);
            sample.frames++;
            if (!current?.querySelector(cell)?.textContent.trim()) sample.blanks++;
            if (canvas !== current?.querySelector('canvas')) sample.replaced = true;
            if (performance.now() - start < 600) requestAnimationFrame(frame);
            else sample.done = true;
        }
        requestAnimationFrame(frame);
    }, true);

    function plot(pane) {
        const host = pane?.querySelector('[_echarts_instance_]');
        const chart = host && window.echarts?.getInstanceByDom(host);
        if (!chart) return null;
        const { start, end } = chart.getOption().dataZoom?.[0] ?? {};
        return {
            id: chart.id, host: [host.clientWidth, host.clientHeight],
            drawn: [chart.getWidth(), chart.getHeight()], zoom: [start, end],
        };
    }

    function snapshot() {
        const dock = query(tool);
        const floating = child && !child.closed ? child.document.querySelector('.tf-float-content') : null;
        const pane = dock || floating;
        const editor = tab('Design Editor')?.closest('[data-dockgroup-root]');
        const evaluation = tab('Optical Evaluation')?.closest('[data-dockgroup-root]');
        const zones = [...(editor?.querySelectorAll('[data-dockzone]') ?? [])];
        const rows = [...document.querySelectorAll('[data-tour="explorer"] [draggable=true]')];
        return {
            viewport: [innerWidth, innerHeight], focus: document.hasFocus(), origin: [screenX, screenY],
            screen: [screen.availWidth, screen.availHeight],
            requested, childOrigin: floating ? [child.screenX, child.screenY] : null,
            explorer: !!document.activeElement?.closest('[data-tour="explorer"]'),
            designs: Object.fromEntries(rows.map(row => [row.textContent.trim(), box(row)])),
            hide: box(query('[data-tour="explorer"] > :first-child .tf-explorer-action:last-child')),
            icon: box(query('.tf-ribbon-command svg'))?.slice(2),
            ribbon: box(query('.tf-ribbon')),
            editor: box(editor), evaluation: box(evaluation), tab: box(tab('Optical Evaluation')),
            divider: box(query('[data-tour="docking"] div[style*="col-resize"]')),
            targets: Object.fromEntries(zones.map(z => [z.dataset.dockzone, box(z)])),
            lit: zones.find(z => zones.every(other => other === z ||
                other.style.backgroundColor !== z.style.backgroundColor))?.dataset.dockzone,
            floating: floating ? [child.innerWidth, child.innerHeight] : null,
            childFocus: !!floating && child.document.hasFocus(),
            plot: plot(pane), canvas: box(pane?.querySelector('canvas')),
            toggle: box(pane?.querySelector('section button[aria-expanded]')),
            value: pane?.querySelector('section:not([aria-busy]) tbody:not([inert]) td:nth-child(2)')?.textContent,
            change,
        };
    }

    let previous;
    async function report() {
        const api = window.electronAPI;
        try {
            if (!api) return;
            const state = snapshot();
            const text = JSON.stringify(state);
            if (text !== previous) {
                await api.saveSettings({ windowCheck: state });
                previous = text;
            }
        } catch (error) {
            await api?.saveSettings({ windowCheck: { error: String(error), stack: error.stack } });
            previous = null;
        } finally {
            setTimeout(report, 100);
        }
    }
    report();
})();
