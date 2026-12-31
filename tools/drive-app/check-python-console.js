// Exercise the interpreter started by the desktop app, including its library paths.
(async () => {
    const text = `
import ssl

design = tf.new_design("Appearance")
design.stack("(HL)^4 H")
image = design.render_appearance(width=32, height=24, quality="draft")
assert image["pngBase64"].startswith("iVBORw0KGgo")
`;
    const result = await window.electronAPI.runScript(crypto.randomUUID(), {
        language: 'python', design: null, fileName: 'appearance.py', filePath: null, text,
    });
    if (result.state !== 'done') throw Error(JSON.stringify(result));
    return { passed: true };
})()
