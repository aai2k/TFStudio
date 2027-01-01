// Run through cdp.mjs with the Analysis tab open in Grouped layout.
(async () => {
    const bar = document.querySelector('[data-tour="ribbon-analysis"][data-layout="grouped"]');
    if (!bar) throw new Error('Open the grouped Analysis ribbon');
    const { width } = bar.style;
    const left = bar.scrollLeft;
    try {
        bar.style.width = '800px';
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (bar.scrollWidth <= bar.clientWidth || !bar.querySelector('[data-stacked]')) {
            throw new Error('Expected stacked commands and horizontal scrolling');
        }

        const bottom = bar.getBoundingClientRect().top + bar.clientHeight;
        const labels = [];
        for (const commands of bar.querySelectorAll('.tf-ribbon-commands')) {
            const label = commands.nextElementSibling;
            const box = label.getBoundingClientRect();
            if (label.scrollHeight > label.clientHeight || Math.round(box.bottom - bottom) > 0) {
                throw new Error('Clipped section name: ' + label.textContent);
            }
            for (const button of commands.querySelectorAll('button')) {
                if (Math.round(button.getBoundingClientRect().bottom - box.top) > 0) {
                    throw new Error('Command overlaps section name: ' + button.textContent);
                }
            }
            labels.push(label.textContent);
        }
        if (!labels.length) throw new Error('No ribbon sections found');
        return labels;
    } finally {
        bar.style.width = width;
        bar.scrollLeft = left;
    }
})()
