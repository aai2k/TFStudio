const maps = import.meta.glob<string>('./environments/*.rgb9e5', { eager: true, query: '?url', import: 'default' });

export async function loadGzipMap(name: string, length: number, signal?: AbortSignal) {
  const url = maps[`./environments/${name}`];
  if (!url) throw new Error('Missing environment asset.');
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error('Could not read the environment asset.');
  const bytes = new Uint8Array(length);
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader();
  let offset = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes.set(chunk.value, offset);
      offset += chunk.value.length;
    }
  } finally { await reader.cancel(); }
  return bytes.subarray(0, offset);
}
