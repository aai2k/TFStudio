/// <reference types="vite/client" />

declare module 'virtual:script-api' {
    export type Parameter = { name: string; value?: string; option?: boolean; info?: string };
    export type Member = { summary: string; args?: Parameter[]; result?: string; async?: boolean };
    export type Api = Record<string, Record<string, Member>>;
    export const python: Api;
    export const javascript: Api;
}
