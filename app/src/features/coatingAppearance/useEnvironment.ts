import { useEffect, useState } from 'react';
import type { Surround } from './environment.js';
import { loadAppearanceEnvironment, type BuiltInPanorama, type RadianceMap } from './environmentMaps.js';
import type { AppearanceQuality } from './renderer.js';

interface EnvironmentView {
  surround: BuiltInPanorama;
  image: RadianceMap;
  quality: AppearanceQuality;
}

async function loadWithPreview(surround: BuiltInPanorama, quality: AppearanceQuality, signal: AbortSignal,
  showPreview: (image: RadianceMap) => void): Promise<RadianceMap> {
  const preview = await loadAppearanceEnvironment(surround, 'draft', signal);
  signal.throwIfAborted();
  if (quality === 'draft') return preview;
  showPreview(preview);
  const map = await loadAppearanceEnvironment(surround, quality, signal);
  return { ...map, preview };
}

function isBuiltIn(surround: Surround): surround is BuiltInPanorama {
  return surround === 'room' || surround === 'studio' || surround === 'softbox';
}

export function useEnvironment(surround: Surround, quality: AppearanceQuality, enabled = true) {
  const [view, setView] = useState<EnvironmentView>();
  const [failed, setFailed] = useState<string>();
  const selection = `${surround}/${quality}`;
  const active = enabled && isBuiltIn(surround);
  useEffect(() => {
    if (!active) return;
    const request = new AbortController();
    const { signal } = request;
    setFailed(undefined);
    void loadWithPreview(surround, quality, signal, image => {
      setView(previous => previous?.surround === surround ? previous : { surround, image, quality: 'draft' });
    }).then(image => {
      if (!signal.aborted) setView({ surround, image, quality });
    }, () => {
      if (!signal.aborted) setFailed(selection);
    });
    return () => request.abort();
  }, [surround, quality, active, selection]);

  const image = enabled && view?.surround === surround ? view.image : null;
  const error = enabled && failed === selection;
  return { image, error, pending: active && !error && (!image || view?.quality !== quality) };
}
