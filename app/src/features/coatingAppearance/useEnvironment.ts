import { useEffect, useState } from 'react';
import type { Surround } from './environment.js';
import { loadAppearanceEnvironment, type BuiltInPanorama, type RadianceMap } from './environmentMaps.js';
import type { AppearanceQuality } from './renderer.js';

interface EnvironmentView {
  surround: BuiltInPanorama;
  image: RadianceMap;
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

export function useEnvironment(surround: Surround, quality: AppearanceQuality, enabled = true) {
  const [view, setView] = useState<EnvironmentView>();
  const [failed, setFailed] = useState<string>();
  const selection = `${surround}/${quality}`;
  useEffect(() => {
    if (!enabled || (surround !== 'room' && surround !== 'studio' && surround !== 'softbox')) return;
    const request = new AbortController();
    const { signal } = request;
    setFailed(undefined);
    void loadWithPreview(surround, quality, signal, image => {
      setView(previous => previous?.surround === surround ? previous : { surround, image });
    }).then(image => {
      if (!signal.aborted) setView({ surround, image });
    }, () => {
      if (!signal.aborted) setFailed(selection);
    });
    return () => request.abort();
  }, [surround, quality, enabled, selection]);

  return { image: enabled && view?.surround === surround ? view.image : null, error: enabled && failed === selection };
}
