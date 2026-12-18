// Run in a fresh test profile. check-appearance-clients.py checks both results.
(async () => {
    function render() {
        const design = tf.newDesign('Appearance');
        design.stack('(HL)^4 H');
        design.exitMedium = 'BK7';
        const coatings = tf.listAppearanceCoatings();
        const image = design.copy().renderAppearance({
            width: 32, height: 24, quality: 'draft', sampleTiltDeg: 15, reflectionOnly: true,
            assignments: { rim: 'front' }, exteriorMedium: 'H2O',
        });
        require('fs').writeFileSync('console-appearance.json', JSON.stringify({ coatings, image }), { flag: 'wx' });
    }

    const result = await window.electronAPI.runScript(crypto.randomUUID(), {
        language: 'javascript', design: null, fileName: 'appearance.js', filePath: null,
        text: '(' + render.toString() + ')()',
    });
    if (result.state !== 'done') throw Error(result.text || JSON.stringify(result));
    return { passed: true };
})()
