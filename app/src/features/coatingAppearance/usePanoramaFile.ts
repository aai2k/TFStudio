import { useEffect, useRef, useState } from 'react';
import type { RadianceMap } from './environmentMaps.js';
import { importPanorama, PanoramaError, type PanoramaErrorCode } from './panoramaImport.js';

export interface PanoramaFile {
  name: string;
  map: RadianceMap;
}

export function usePanoramaFile(onChange: (file: PanoramaFile | null) => void) {
  const active = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<PanoramaErrorCode | null>(null);
  useEffect(() => () => { active.current++; }, []);

  async function load(file: File) {
    const request = ++active.current;
    setError(null);
    setLoading(true);
    try {
      const map = await importPanorama(file);
      if (request === active.current) onChange({ name: file.name, map });
    } catch (reason) {
      if (request === active.current) setError(reason instanceof PanoramaError ? reason.code : 'panoramaReadError');
    } finally {
      if (request === active.current) setLoading(false);
    }
  }

  function clear() {
    active.current++;
    setError(null);
    setLoading(false);
    onChange(null);
  }
  return { load, clear, loading, error };
}
