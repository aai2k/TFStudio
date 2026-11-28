const DOCS = 'https://docs.tfstudio.xyz/';

export type HelpRequest = { anchor?: string; locale?: string };

export function helpUrl({ anchor = 'index', locale = 'en' }: HelpRequest = {}) {
    const slug = anchor !== 'index' && /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(anchor) ? `${anchor}/` : '';
    return `${DOCS}${locale === 'zh' ? 'zh/' : ''}${slug}`;
}
