const DOCS = 'https://docs.tfstudio.xyz/';

export function helpUrl({ anchor = 'index', locale = 'en' } = {}) {
    const slug = anchor !== 'index' && /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(anchor) ? `${anchor}/` : '';
    return `${DOCS}${locale === 'zh' ? 'zh/' : ''}${slug}`;
}
