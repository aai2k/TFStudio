// The app's jsdom and the offline manual's Astro set the lowest compatible Node releases.
const [major, minor, patch] = process.versions.node.split('.').map(Number);
const supported22 = major === 22 && minor * 1000 + patch >= 23004;
const supported24 = major === 24 && minor >= 15;
const supported = supported22 || supported24 || major >= 26;
if (!supported) {
    console.error('Node ' + process.versions.node + ' cannot build the app and manual. CI uses 24.18.0.');
    process.exitCode = 1;
}
