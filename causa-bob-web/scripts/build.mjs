#!/usr/bin/env node
/**
 * causa-bob-web build
 *
 *  - renders site pages from src/pages with src/partials
 *  - renders every docs/**\/*.md (+ GETTING_STARTED.md) from the repository into HTML
 *  - writes a client-side search index, sitemap, robots.txt
 *  - validates internal links and anchors
 *
 * All generated links are RELATIVE, so the same build works at the root of a
 * domain, under /<repo>/ and under /<repo>/branch/<name>/ on GitHub Pages.
 *
 * Environment (all optional):
 *   SITE_URL          absolute URL the site is served from (enables sitemap + canonical + OG url)
 *   BRANCH_NAME       branch being built (shows a "preview build" banner unless main/master)
 *   GITHUB_SHA        commit being built (shown in the footer of preview builds)
 *   GITHUB_REPOSITORY owner/name, used for "Edit on GitHub" links
 *   REPO_ROOT         repository root that holds docs/ (default: parent of causa-bob-web)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { Marked } from 'marked';
import hljs from 'highlight.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(process.env.REPO_ROOT || path.join(SITE_DIR, '..'));
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const SRC = path.join(SITE_DIR, 'src');
const DIST = path.join(SITE_DIR, 'dist');

const site = JSON.parse(fs.readFileSync(path.join(SRC, 'data', 'site.json'), 'utf8'));
const env = process.env;
const SITE_URL = (env.SITE_URL || '').replace(/\/+$/, '');
const BRANCH = env.BRANCH_NAME || env.GITHUB_REF_NAME || '';
const IS_PREVIEW = Boolean(BRANCH) && !['main', 'master'].includes(BRANCH);
const SHA = (env.GITHUB_SHA || '').slice(0, 7);
const SOURCE_REPO = env.GITHUB_REPOSITORY ? `https://github.com/${env.GITHUB_REPOSITORY}` : site.repo;
const SOURCE_BRANCH = BRANCH || 'main';
const BLOB = `${SOURCE_REPO}/blob/${SOURCE_BRANCH}`;
const TREE = `${SOURCE_REPO}/tree/${SOURCE_BRANCH}`;
const BASE_PATH = SITE_URL ? new URL(SITE_URL).pathname.replace(/\/+$/, '') : '';

/* ------------------------------------------------------------------ utils */
const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, s) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
};
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textOf = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
const slugify = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
const relUrl = (from, to) => path.posix.relative(path.posix.dirname(from), to) || path.posix.basename(to);
const rootPrefix = (url) => {
  const depth = url.split('/').length - 1;
  return depth === 0 ? './' : '../'.repeat(depth);
};
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of walk(from)) {
    const target = path.join(to, path.relative(from, f));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(f, target);
  }
}
function gitDate(relPath) {
  try {
    const out = execSync(`git log -1 --format=%cs -- "${relPath}"`, { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return out || '';
  } catch {
    return '';
  }
}

/* --------------------------------------------------------------- templates */
const partials = {};
for (const f of fs.readdirSync(path.join(SRC, 'partials'))) partials[f.replace(/\.html$/, '')] = read(path.join(SRC, 'partials', f));

function render(tpl, ctx) {
  let out = tpl;
  for (let i = 0; i < 4 && /\{\{>/.test(out); i++) {
    out = out.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (m, n) => {
      if (!(n in partials)) throw new Error(`Unknown partial: ${n}`);
      return partials[n];
    });
  }
  // single pass: substituted values are not rescanned (docs contain literal {{BASE_URL}})
  return out.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in ctx ? ctx[k] : m));
}

function parseMeta(src) {
  const m = src.match(/^<!--meta:(\{[\s\S]*?\})-->\s*/);
  if (!m) return { meta: {}, body: src };
  return { meta: JSON.parse(m[1]), body: src.slice(m[0].length) };
}

/* ----------------------------------------------------------------- markdown */
const GROUPS = [
  { id: 'start', label: 'Getting started' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'api', label: 'API reference' },
  { id: 'tunables', label: 'Configuration' },
  { id: 'llm', label: 'LLM providers' },
  { id: 'skills', label: 'Agent skills' },
  { id: 'deployment', label: 'Deployment' },
  { id: 'development', label: 'Development' },
  { id: 'tools', label: 'Tools' }
];
const groupLabel = (id) => (GROUPS.find((g) => g.id === id) || { label: id }).label;
const groupIcon = {
  start: 'M5 3l14 9-14 9V3z',
  architecture: 'M3 3h7v7H3zM14 3h7v7h-7zM8.5 14h7v7h-7z',
  api: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
  tunables: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M10 10v4M18 16v4',
  llm: 'M12 3a6 6 0 00-6 6c0 2 1 3 2 4v3h8v-3c1-1 2-2 2-4a6 6 0 00-6-6zM9 20h6',
  skills: 'M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z',
  deployment: 'M12 3v12m0 0l-4-4m4 4l4-4M4 19h16',
  development: 'M7 8l-4 4 4 4M17 8l4 4-4 4M14 4l-4 16',
  tools: 'M14.7 6.3a4 4 0 005 5L10 21l-4-4 8.7-10.7z'
};

const state = { doc: null, slugs: new Map(), headings: [], seenH1: false, hasMermaid: false, broken: [] };

function resolveLink(href) {
  const [rawPath, hash] = href.split('#');
  const cleanPath = rawPath.split('?')[0];
  const hashPart = hash ? `#${hash}` : '';
  if (!cleanPath) return { href: hashPart || '#', external: false };
  const fromDir = path.posix.dirname(state.doc.src);
  let repoPath = path.posix.normalize(path.posix.join(fromDir, cleanPath));
  // Some docs write links relative to the repository root instead of the file.
  if (!docsBySrc.has(repoPath) && !fs.existsSync(path.join(REPO_ROOT, repoPath))) {
    const fromRoot = path.posix.normalize(cleanPath);
    if (docsBySrc.has(fromRoot) || fs.existsSync(path.join(REPO_ROOT, fromRoot))) repoPath = fromRoot;
  }
  if (repoPath.startsWith('..')) {
    state.broken.push(href);
    return { href, external: false };
  }
  const target = docsBySrc.get(repoPath);
  if (target) return { href: relUrl(state.doc.url, target.url) + hashPart, external: false };
  const abs = path.join(REPO_ROOT, repoPath);
  if (fs.existsSync(abs)) {
    const isDir = fs.statSync(abs).isDirectory();
    return { href: `${isDir ? TREE : BLOB}/${repoPath}${hashPart}`, external: true, repo: true };
  }
  state.broken.push(href);
  return { href, external: false };
}

const CODE_LANG_ALIAS = { env: 'ini', console: 'bash', shell: 'bash', sh: 'bash', zsh: 'bash', yml: 'yaml', promql: 'plaintext', text: 'plaintext', txt: 'plaintext' };

const marked = new Marked({
  gfm: true,
  renderer: {
    heading({ tokens, depth }) {
      const inner = this.parser.parseInline(tokens);
      const text = textOf(inner);
      if (depth === 1 && !state.seenH1) {
        state.seenH1 = true;
        state.doc.title = text;
        return '';
      }
      let slug = slugify(text);
      const n = state.slugs.get(slug) || 0;
      state.slugs.set(slug, n + 1);
      if (n > 0) slug = `${slug}-${n}`;
      if (depth >= 2 && depth <= 3) state.headings.push({ depth, id: slug, text });
      return `<h${depth} id="${slug}">${inner}<a class="anchor" href="#${slug}" aria-label="Link to this section">#</a></h${depth}>\n`;
    },
    code({ text, lang }) {
      let l = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      if (l === 'mermaid') {
        state.hasMermaid = true;
        return `<figure class="diagram"><div class="mermaid" data-source="${esc(text)}">${esc(text)}</div></figure>\n`;
      }
      l = CODE_LANG_ALIAS[l] || l;
      let body;
      let label = l || 'text';
      if (l && l !== 'plaintext' && hljs.getLanguage(l)) body = hljs.highlight(text, { language: l, ignoreIllegals: true }).value;
      else {
        body = esc(text);
        if (!l || l === 'plaintext') label = lang && lang.trim() ? lang.trim().split(/\s+/)[0] : 'text';
      }
      return `<div class="code-block"><div class="code-head"><span class="code-lang">${esc(label)}</span><button class="copy-btn" type="button" aria-label="Copy code to clipboard">Copy</button></div><pre><code class="hljs${l ? ` language-${esc(l)}` : ''}">${body}</code></pre></div>\n`;
    },
    link({ href, title, tokens }) {
      const inner = this.parser.parseInline(tokens);
      const t = title ? ` title="${esc(title)}"` : '';
      if (/^(https?:|mailto:|tel:)/i.test(href)) {
        const ext = /^https?:/i.test(href);
        return `<a href="${esc(href)}"${t}${ext ? ' class="ext" target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`;
      }
      if (href.startsWith('#')) return `<a href="${esc(href)}"${t}>${inner}</a>`;
      const r = resolveLink(href);
      return `<a href="${esc(r.href)}"${t}${r.external ? ' class="ext" target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`;
    },
    image({ href, title, text }) {
      const t = title ? ` title="${esc(title)}"` : '';
      return `<img src="${esc(href)}" alt="${esc(text)}"${t} loading="lazy">`;
    }
  }
});

function stripFrontMatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return { fm: {}, md };
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (kv) fm[kv[1]] = kv[2];
  }
  return { fm, md: md.slice(m[0].length) };
}

/* ------------------------------------------------------------- discover docs */
const docs = [];
const docsBySrc = new Map();

function addDoc(src, url, group) {
  const abs = path.join(REPO_ROOT, src);
  const { fm, md } = stripFrontMatter(read(abs));
  const doc = { src, url, group, md, fm, title: path.basename(src, '.md'), desc: '', html: '', headings: [], text: '', hasMermaid: false, updated: '' };
  docs.push(doc);
  docsBySrc.set(src, doc);
}

if (fs.existsSync(path.join(REPO_ROOT, 'GETTING_STARTED.md'))) addDoc('GETTING_STARTED.md', 'docs/getting-started.html', 'start');
if (fs.existsSync(DOCS_DIR)) {
  for (const f of walk(DOCS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const src = path.relative(REPO_ROOT, f).split(path.sep).join('/');
    const parts = src.split('/'); // docs/<group>/<file>.md
    const group = parts.length > 2 ? parts[1] : 'start';
    const base = path.basename(src, '.md');
    const dirUrl = parts.slice(0, -1).join('/');
    const url = base.toLowerCase() === 'readme' ? `${dirUrl}/index.html` : `${dirUrl}/${base}.html`;
    addDoc(src, url, group);
  }
}

function plainDescription(md) {
  for (const tok of marked.lexer(md)) {
    if (tok.type !== 'paragraph') continue;
    const t = textOf(marked.parseInline(tok.text));
    if (/^(version|last updated|date|status)\b/i.test(t) || /last updated/i.test(t)) continue;
    if (t.length < 25) continue;
    return t.length > 170 ? `${t.slice(0, 167).replace(/\s+\S*$/, '')}…` : t;
  }
  return '';
}

for (const d of docs) {
  state.doc = d;
  state.slugs = new Map();
  state.headings = [];
  state.seenH1 = false;
  state.hasMermaid = false;
  d.html = marked
    .parse(d.md)
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
  d.headings = state.headings;
  d.hasMermaid = state.hasMermaid;
  d.desc = d.fm.description || plainDescription(d.md);
  d.text = textOf(d.html.replace(/<(pre|button)[\s\S]*?<\/\1>/g, ' ')).replace(/#\s/g, ' ').replace(/\s+/g, ' ');
  d.updated = gitDate(d.src);
}

docs.sort((a, b) => {
  const ga = GROUPS.findIndex((g) => g.id === a.group);
  const gb = GROUPS.findIndex((g) => g.id === b.group);
  if (ga !== gb) return (ga < 0 ? 99 : ga) - (gb < 0 ? 99 : gb);
  const ia = /index\.html$/.test(a.url) ? 0 : 1;
  const ib = /index\.html$/.test(b.url) ? 0 : 1;
  if (ia !== ib) return ia - ib;
  return a.title.localeCompare(b.title);
});

const groupsPresent = GROUPS.filter((g) => docs.some((d) => d.group === g.id));
for (const d of docs) if (!GROUPS.some((g) => g.id === d.group)) groupsPresent.push({ id: d.group, label: d.group });

/* --------------------------------------------------------------- downloads */
const downloads = [];
for (const [src, label] of [
  ['docs/api/openapi.yaml', 'OpenAPI specification'],
  ['docs/api/postman-collection.json', 'Postman collection']
]) {
  if (fs.existsSync(path.join(REPO_ROOT, src))) downloads.push({ label, url: `docs/downloads/${path.basename(src)}`, src });
}

/* ---------------------------------------------------------------- build out */
fs.rmSync(DIST, { recursive: true, force: true });
copyDir(path.join(SRC, 'assets'), path.join(DIST, 'assets'));
const mermaidSrc = path.join(SITE_DIR, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
if (docs.some((d) => d.hasMermaid)) {
  if (!fs.existsSync(mermaidSrc)) throw new Error('mermaid is not installed. Run `npm ci` first.');
  fs.mkdirSync(path.join(DIST, 'assets', 'js', 'vendor'), { recursive: true });
  fs.copyFileSync(mermaidSrc, path.join(DIST, 'assets', 'js', 'vendor', 'mermaid.min.js'));
}
for (const d of downloads) {
  fs.mkdirSync(path.join(DIST, 'docs', 'downloads'), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, d.src), path.join(DIST, d.url));
}
write(path.join(DIST, '.nojekyll'), '');

const docCount = docs.length;
const baseCtx = (url, meta) => {
  const root = meta.root || rootPrefix(url);
  const title = meta.title ? `${meta.title} · ${site.name}` : `${site.name} · ${site.tagline}`;
  const desc = meta.description || site.description;
  const canonical = SITE_URL ? `${SITE_URL}/${url === 'index.html' ? '' : url}` : '';
  return {
    root,
    navHome: meta.nav === 'home' ? ' aria-current="page"' : '',
    navStart: meta.nav === 'start' ? ' aria-current="page"' : '',
    navDocs: meta.nav === 'docs' ? ' aria-current="page"' : '',
    navAbout: meta.nav === 'about' ? ' aria-current="page"' : '',
    navContact: meta.nav === 'contact' ? ' aria-current="page"' : '',
    title: esc(title),
    description: esc(desc),
    canonical: canonical
      ? `<link rel="canonical" href="${canonical}"><meta property="og:url" content="${canonical}">`
      : '',
    repo: site.repo,
    sourceRepo: SOURCE_REPO,
    year: String(new Date().getFullYear()),
    docCount: String(docCount),
    banner: IS_PREVIEW
      ? `<div class="preview-banner" role="note">Preview build of branch <code>${esc(BRANCH)}</code>${SHA ? ` @ <code>${SHA}</code>` : ''}. <a href="${site.repo}">Project home</a></div>`
      : '',
    buildInfo: IS_PREVIEW ? `Branch ${esc(BRANCH)}${SHA ? ` · ${SHA}` : ''}` : '',
    extraHead: IS_PREVIEW ? '<meta name="robots" content="noindex, nofollow">' : meta.extraHead || '',
    scripts: (meta.scripts || [])
      .map((s) => `<script defer src="${root}assets/js/${s}"></script>`)
      .join('\n')
  };
};

function writePage(url, content, meta) {
  const ctx = baseCtx(url, meta);
  const html = render(partials.layout, { ...ctx, content });
  write(path.join(DIST, url), html);
}

/* ---- static pages */
const sitemapUrls = [];
for (const f of fs.readdirSync(path.join(SRC, 'pages')).sort()) {
  const url = f;
  const { meta, body } = parseMeta(read(path.join(SRC, 'pages', f)));
  // 404 can be served from any URL depth, so it must use absolute paths.
  if (f === '404.html') meta.root = `${BASE_PATH}/`;
  const ctx = baseCtx(url, meta);
  writePage(url, render(body, ctx), meta);
  if (f !== '404.html') sitemapUrls.push(url);
}

/* ---- docs pages */
function buildSidebar(current) {
  const html = [];
  for (const g of groupsPresent) {
    const items = docs.filter((d) => d.group === g.id);
    const isOpen = (current && current.group === g.id) || g.id === 'start';
    html.push(
      `<details class="side-group"${isOpen ? ' open' : ''}><summary><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="${groupIcon[g.id] || groupIcon.tools}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(g.label)}</summary><ul>`
    );
    for (const d of items) {
      const from = current ? current.url : 'docs/index.html';
      const active = current && current.url === d.url;
      html.push(
        `<li><a href="${relUrl(from, d.url)}"${active ? ' aria-current="page"' : ''}>${esc(d.title)}</a></li>`
      );
    }
    html.push('</ul></details>');
  }
  if (downloads.length) {
    html.push('<details class="side-group"><summary><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Downloads</summary><ul>');
    for (const d of downloads) {
      const from = current ? current.url : 'docs/index.html';
      html.push(`<li><a href="${relUrl(from, d.url)}" download>${esc(d.label)}</a></li>`);
    }
    html.push('</ul></details>');
  }
  return html.join('\n');
}

const docTpl = read(path.join(SRC, 'templates', 'doc.html'));
const docsIndexTpl = read(path.join(SRC, 'templates', 'docs-index.html'));

docs.forEach((d, i) => {
  const prev = docs[i - 1];
  const next = docs[i + 1];
  const toc = d.headings.length
    ? `<aside class="docs-toc" aria-label="On this page"><p class="toc-title">On this page</p><ul>${d.headings
        .map((h) => `<li class="d${h.depth}"><a href="#${h.id}">${esc(h.text)}</a></li>`)
        .join('')}</ul></aside>`
    : '';
  const pager = `<div class="pager">${
    prev ? `<a class="prev" href="${relUrl(d.url, prev.url)}"><span>Previous</span>${esc(prev.title)}</a>` : '<span></span>'
  }${next ? `<a class="next" href="${relUrl(d.url, next.url)}"><span>Next</span>${esc(next.title)}</a>` : '<span></span>'}</div>`;
  const root = rootPrefix(d.url);
  const meta = {
    title: d.title,
    description: d.desc,
    nav: d.src === 'GETTING_STARTED.md' ? 'start' : 'docs',
    scripts: [...(d.hasMermaid ? ['vendor/mermaid.min.js'] : []), 'docs.js']
  };
  const content = render(docTpl, {
    ...baseCtx(d.url, meta),
    sidebar: buildSidebar(d),
    noToc: toc ? '' : ' no-toc',
    docsHome: `${root}docs/index.html`,
    groupLabel: esc(groupLabel(d.group)),
    docTitle: esc(d.title),
    updated: d.updated ? `<span>Updated ${esc(d.updated)}</span>` : '',
    editUrl: `${SOURCE_REPO}/edit/${SOURCE_BRANCH}/${d.src}`,
    srcPath: esc(d.src),
    body: d.html,
    toc,
    pager
  });
  writePage(d.url, content, meta);
  sitemapUrls.push(d.url);
});

/* ---- docs landing */
{
  const url = 'docs/index.html';
  const gs = groupsPresent
    .map((g) => {
      const items = docs.filter((d) => d.group === g.id);
      return `<section class="docs-group" id="${g.id}"><h2><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${groupIcon[g.id] || groupIcon.tools}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(g.label)}</h2><div class="docs-cards">${items
        .map(
          (d) =>
            `<a class="doc-card" href="${relUrl(url, d.url)}"><strong>${esc(d.title)}</strong><span>${esc(d.desc)}</span></a>`
        )
        .join('')}</div></section>`;
    })
    .join('\n');
  const dl = downloads
    .map((d) => `<a class="doc-card" href="${relUrl(url, d.url)}" download><strong>${esc(d.label)}</strong><span>${esc(path.basename(d.url))}</span></a>`)
    .join('');
  const meta = { title: 'Documentation', description: 'Guides, API reference, configuration and architecture docs for Causa.', nav: 'docs', scripts: ['docs.js'] };
  const gettingStarted = docsBySrc.get('GETTING_STARTED.md');
  const content = render(docsIndexTpl, {
    ...baseCtx(url, meta),
    sidebar: buildSidebar(null),
    groups: gs,
    downloads: dl ? `<section class="docs-group" id="downloads"><h2>Downloads</h2><div class="docs-cards">${dl}</div></section>` : '',
    gettingStartedUrl: gettingStarted ? relUrl(url, gettingStarted.url) : '#'
  });
  writePage(url, content, meta);
  sitemapUrls.push(url);
}

/* ---- search index */
const searchIndex = [
  ...site.searchPages.map((p) => ({ t: p.title, u: p.url, g: p.group, h: [], x: p.text })),
  ...docs.map((d) => ({
    t: d.title,
    u: d.url,
    g: groupLabel(d.group),
    h: d.headings.map((h) => ({ t: h.text, id: h.id })),
    x: d.text.slice(0, 16000)
  }))
];
write(path.join(DIST, 'assets', 'search-index.json'), JSON.stringify(searchIndex));

/* ---- sitemap + robots */
if (SITE_URL) {
  const today = new Date().toISOString().slice(0, 10);
  write(
    path.join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
      .map((u) => `  <url><loc>${SITE_URL}/${u === 'index.html' ? '' : u}</loc><lastmod>${today}</lastmod></url>`)
      .join('\n')}\n</urlset>\n`
  );
  write(
    path.join(DIST, 'robots.txt'),
    `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`
  );
}

/* --------------------------------------------------------------- link check */
function checkLinks() {
  const files = walk(DIST).filter((f) => f.endsWith('.html'));
  const idsByFile = new Map();
  for (const f of files) {
    const html = read(f);
    idsByFile.set(f, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  const problems = [];
  for (const f of files) {
    const rel = path.relative(DIST, f).split(path.sep).join('/');
    const isDoc = rel.startsWith('docs/') && rel !== 'docs/index.html';
    const html = read(f).replace(/<(pre|code)[\s\S]*?<\/\1>/g, '');
    for (const m of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      const raw = m[1].replace(/&amp;/g, '&');
      if (!raw || /^(https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(raw) || raw === '#') continue;
      if (rel === '404.html' && raw.startsWith('/')) continue;
      const [p, hash] = raw.split('#');
      let target = f;
      if (p) {
        target = path.resolve(path.dirname(f), p.split('?')[0]);
        if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
        if (!fs.existsSync(target)) {
          problems.push({ file: rel, link: raw, why: 'missing file', isDoc });
          continue;
        }
      }
      if (hash && target.endsWith('.html')) {
        const ids = idsByFile.get(target);
        if (ids && !ids.has(hash) && !ids.has(decodeURIComponent(hash))) problems.push({ file: rel, link: raw, why: 'missing anchor', isDoc });
      }
    }
  }
  return problems;
}

const problems = checkLinks();
const hard = problems.filter((p) => !p.isDoc);
const soft = problems.filter((p) => p.isDoc);
if (state.broken.length) soft.push(...state.broken.map((l) => ({ file: '(markdown)', link: l, why: 'unresolvable relative link', isDoc: true })));

const pages = walk(DIST).filter((f) => f.endsWith('.html')).length;
console.log(`Built ${pages} pages (${docCount} documentation pages) → ${path.relative(process.cwd(), DIST) || 'dist'}`);
if (soft.length) {
  console.warn(`\n${soft.length} link warning(s) inside documentation sources:`);
  for (const p of soft.slice(0, 40)) console.warn(`  ${p.file}: ${p.link} (${p.why})`);
  if (soft.length > 40) console.warn(`  … and ${soft.length - 40} more`);
}
if (hard.length) {
  console.error(`\n${hard.length} broken link(s) in site pages:`);
  for (const p of hard) console.error(`  ${p.file}: ${p.link} (${p.why})`);
  process.exit(1);
}
