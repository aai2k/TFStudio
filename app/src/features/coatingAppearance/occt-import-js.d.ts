declare module 'occt-import-js' {
    interface ImportOptions {
        linearUnit: 'millimeter';
        linearDeflectionType?: 'bounding_box_ratio';
        linearDeflection?: number;
        angularDeflection?: number;
    }
    interface OcctImporter {
        ReadStepFile(data: Uint8Array, options: ImportOptions): import('./cadModel').OcctResult;
    }
    export default function init(options?: { locateFile?: (path: string) => string }): Promise<OcctImporter>;
}
