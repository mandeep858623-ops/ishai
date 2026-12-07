import { transform } from 'sucrase';
import type { WebsiteAsset, WebsiteFile, WebsiteFramework } from './websiteBuilderStorage';

export interface PreviewBuildResult {
  srcDoc: string;
  activePage: string;
  availablePages: string[];
  compileErrors: Array<{ path: string; message: string }>;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceAssetReferences(source: string, assets: WebsiteAsset[]): string {
  if (!assets || assets.length === 0) return source;
  let output = source;
  for (const asset of assets) {
    if (!asset?.path || !asset?.dataUrl) continue;
    const clean = asset.path.replace(/^\/+/, '');
    const candidates = [
      clean,
      `./${clean}`,
      `/${clean}`,
      `public/${clean}`,
      `/public/${clean}`,
    ];
    for (const candidate of candidates) {
      const pattern = new RegExp(`(['"\\(])${escapeRegExp(candidate)}(['"\\)])`, 'g');
      output = output.replace(pattern, `$1${asset.dataUrl}$2`);
    }
  }
  return output;
}

const PREVIEW_TELEMETRY_SCRIPT = `
<script>
(function() {
  function post(type, payload) {
    try {
      window.parent.postMessage(Object.assign({ source: 'wbx-preview', type: type }, payload), '*');
    } catch (e) {}
  }

  var origLog = console.log;
  var origWarn = console.warn;
  var origErr = console.error;

  function formatArgs(args) {
    return Array.prototype.slice.call(args).map(function(a) {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.message || String(a);
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    }).join(' ');
  }

  console.log = function() {
    post('console', { level: 'log', message: formatArgs(arguments) });
    origLog.apply(console, arguments);
  };
  console.warn = function() {
    post('console', { level: 'warn', message: formatArgs(arguments) });
    origWarn.apply(console, arguments);
  };
  console.error = function() {
    post('console', { level: 'error', message: formatArgs(arguments) });
    origErr.apply(console, arguments);
  };

  window.addEventListener('error', function(e) {
    var msg = (e && e.message) ? e.message : 'Uncaught runtime error';
    if (e && e.lineno) msg += ' (line ' + e.lineno + ')';
    post('console', { level: 'error', message: msg });
  });

  window.addEventListener('unhandledrejection', function(e) {
    var reason = e && e.reason ? (e.reason.message || String(e.reason)) : 'Unhandled Promise rejection';
    post('console', { level: 'error', message: 'Promise Rejection: ' + reason });
  });

  document.addEventListener('click', function(e) {
    var target = e.target;
    while (target && target.tagName !== 'A') {
      target = target.parentElement;
    }
    if (!target) return;
    var href = target.getAttribute('href');
    if (!href) return;

    if (href.startsWith('#')) {
      var hashEl = document.querySelector(href);
      if (hashEl) {
        e.preventDefault();
        hashEl.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }

    if (/^(mailto:|tel:)/i.test(href)) return;
    if (/^https?:\\/\\//i.test(href)) {
      e.preventDefault();
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }

    e.preventDefault();
    var normalized = href.replace(/^\\.\\//, '').replace(/^\\//, '');
    if (!normalized) normalized = 'index.html';
    post('navigate', { page: normalized });
  }, true);
})();
</script>
`;

function resolveRelativeModule(fromFile: string, specifier: string, modulePaths: Set<string>): string | null {
  const cleanSpec = specifier.split('?')[0].split('#')[0];
  const fromDirParts = fromFile.split('/').slice(0, -1);

  let targetParts: string[];
  if (cleanSpec.startsWith('/')) {
    targetParts = cleanSpec.replace(/^\/+/, '').split('/');
  } else {
    targetParts = [...fromDirParts];
    for (const seg of cleanSpec.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') targetParts.pop();
      else targetParts.push(seg);
    }
  }

  const base = targetParts.join('/');
  const candidates = [
    base,
    `${base}.jsx`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.ts`,
    `${base}.json`,
    `${base}/index.jsx`,
    `${base}/index.tsx`,
    `${base}/index.js`,
    `${base}/index.ts`,
  ];

  for (const c of candidates) {
    if (modulePaths.has(c)) return c;
  }
  return null;
}

function buildHtmlPreview(
  files: WebsiteFile[],
  assets: WebsiteAsset[],
  requestedPage: string
): PreviewBuildResult {
  const htmlFiles = files.filter((f) => f.path.toLowerCase().endsWith('.html') || f.path.toLowerCase().endsWith('.htm'));
  const availablePages = htmlFiles.map((f) => f.path);

  const normalizedRequested = requestedPage.replace(/^\//, '').replace(/^\.\//, '');
  const targetFile =
    htmlFiles.find((f) => f.path === normalizedRequested) ||
    htmlFiles.find((f) => f.path === `${normalizedRequested}.html`) ||
    htmlFiles.find((f) => f.path === 'index.html') ||
    htmlFiles[0];

  if (!targetFile) {
    return {
      srcDoc: '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:32px;background:#0f172a;color:#e2e8f0"><h2>No HTML entry file found</h2><p>Add an index.html file to preview this website.</p></body></html>',
      activePage: 'index.html',
      availablePages,
      compileErrors: [{ path: 'index.html', message: 'Missing index.html file.' }],
    };
  }

  let html = replaceAssetReferences(targetFile.content, assets);
  const fileMap = new Map(files.map((f) => [f.path, f]));

  html = html.replace(/<link[^>]+rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi, (full, href) => {
    const cleanHref = href.replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
    const cssFile = fileMap.get(cleanHref);
    if (!cssFile) return full;
    const cssContent = replaceAssetReferences(cssFile.content, assets);
    return `<style data-file="${cleanHref}">\n${cssContent}\n</style>`;
  });

  html = html.replace(/<script[^>]*src=["']([^"']+)["'][^>]*><\/script>/gi, (full, src) => {
    if (/^https?:\/\//i.test(src)) return full;
    const cleanSrc = src.replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
    const jsFile = fileMap.get(cleanSrc);
    if (!jsFile) return full;
    const jsContent = replaceAssetReferences(jsFile.content, assets).replace(/<\/script>/gi, '<\\/script>');
    return `<script data-file="${cleanSrc}">\n${jsContent}\n</script>`;
  });

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${PREVIEW_TELEMETRY_SCRIPT}`);
  } else {
    html = `${PREVIEW_TELEMETRY_SCRIPT}\n${html}`;
  }

  return {
    srcDoc: html,
    activePage: targetFile.path,
    availablePages: availablePages.length > 0 ? availablePages : ['index.html'],
    compileErrors: [],
  };
}

function buildReactPreview(
  files: WebsiteFile[],
  assets: WebsiteAsset[],
  runtimeOrigin: string
): PreviewBuildResult {
  const compileErrors: Array<{ path: string; message: string }> = [];
  const fileMap = new Map(files.map((f) => [f.path, f]));
  const modulePaths = new Set(files.map((f) => f.path));

  const cssBlocks: string[] = [];
  for (const f of files) {
    if (f.path.endsWith('.css')) {
      const cleanedCss = replaceAssetReferences(f.content, assets).replace(/@import\s+["'][^"']+["'];?/g, '');
      cssBlocks.push(`<style data-file="${f.path}">\n${cleanedCss}\n</style>`);
    }
  }

  const compiledModules: Record<string, string> = {};

  for (const f of files) {
    const ext = f.path.split('.').pop()?.toLowerCase() || '';
    if (ext === 'json') {
      compiledModules[f.path] = `module.exports = ${f.content || '{}'};`;
      continue;
    }
    if (ext !== 'js' && ext !== 'jsx' && ext !== 'ts' && ext !== 'tsx' && ext !== 'mjs') {
      continue;
    }
    if (f.path.startsWith('vite.config.')) continue;

    try {
      const codeWithAssets = replaceAssetReferences(f.content, assets);
      const transforms: Array<'jsx' | 'typescript' | 'imports'> = ['imports'];
      if (ext === 'jsx' || ext === 'tsx') transforms.push('jsx');
      if (ext === 'ts' || ext === 'tsx') transforms.push('typescript');

      const transformed = transform(codeWithAssets, {
        transforms,
        jsxRuntime: 'classic',
        production: true,
      });

      compiledModules[f.path] = transformed.code;
    } catch (err: any) {
      compileErrors.push({
        path: f.path,
        message: err?.message || 'Syntax compilation error',
      });
    }
  }

  const entryCandidates = [
    'src/main.tsx',
    'src/main.jsx',
    'src/index.tsx',
    'src/index.jsx',
    'src/App.tsx',
    'src/App.jsx',
  ];
  const entryPath =
    entryCandidates.find((c) => Boolean(compiledModules[c])) ||
    Object.keys(compiledModules).find((k) => k.startsWith('src/')) ||
    Object.keys(compiledModules)[0];

  if (!entryPath && compileErrors.length === 0) {
    compileErrors.push({
      path: 'src/App.jsx',
      message: 'No React entry file (src/main.jsx or src/App.jsx) found.',
    });
  }

  const resolutionTable: Record<string, Record<string, string>> = {};
  for (const fromPath of Object.keys(compiledModules)) {
    resolutionTable[fromPath] = {};
    const matches = compiledModules[fromPath].matchAll(/require\(\s*["']([^"']+)["']\s*\)/g);
    for (const match of matches) {
      const spec = match[1];
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const resolved = resolveRelativeModule(fromPath, spec, modulePaths);
        if (resolved) {
          resolutionTable[fromPath][spec] = resolved;
        }
      }
    }
  }

  const indexHtmlFile = fileMap.get('index.html');
  const titleMatch = indexHtmlFile?.content.match(/<title>([^<]*)<\/title>/i);
  const pageTitle = titleMatch?.[1] || 'Website Preview';
  const externalLinks = (indexHtmlFile?.content.match(/<link[^>]+href=["']https?:\/\/[^"']+["'][^>]*>/gi) || []).join('\n    ');

  if (compileErrors.length > 0) {
    const errorHtml = compileErrors
      .map(
        (e) =>
          `<div style="margin-bottom:12px;padding:12px;border-radius:8px;background:#1e1b2e;border:1px solid #ef4444;"><strong style="color:#fca5a5;">${e.path}</strong><pre style="margin:6px 0 0;white-space:pre-wrap;color:#fecaca;font-size:12px;">${e.message
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')}</pre></div>`
      )
      .join('');

    return {
      srcDoc: `<!DOCTYPE html><html><head>${PREVIEW_TELEMETRY_SCRIPT}</head><body style="margin:0;padding:24px;background:#090d16;color:#f8fafc;font-family:Inter,system-ui,sans-serif;"><h2 style="color:#f87171;margin-top:0;">Build / Syntax Error</h2>${errorHtml}</body></html>`,
      activePage: 'index.html',
      availablePages: ['index.html'],
      compileErrors,
    };
  }

  const escapedModulesJson = JSON.stringify(compiledModules).replace(/<\/script>/gi, '<\\/script>');
  const escapedResTableJson = JSON.stringify(resolutionTable).replace(/<\/script>/gi, '<\\/script>');
  const runtimeUrl = `${runtimeOrigin}/wbx-runtime.js`;

  const bootScript = `
<script>
(function() {
  var modules = ${escapedModulesJson};
  var resTable = ${escapedResTableJson};
  var entryPath = ${JSON.stringify(entryPath || '')};
  var cache = {};

  function showFatal(title, err) {
    var msg = (err && err.stack) ? err.stack : (err && err.message ? err.message : String(err));
    console.error(title + ': ' + msg);
    var root = document.getElementById('root') || document.body;
    root.innerHTML = '<div style="padding:24px;background:#090d16;color:#f8fafc;min-height:100vh;font-family:Inter,system-ui,sans-serif;">' +
      '<div style="max-width:720px;margin:0 auto;padding:20px;border:1px solid #ef4444;border-radius:12px;background:#18121e;">' +
      '<h2 style="margin-top:0;color:#f87171;">' + title + '</h2>' +
      '<pre style="white-space:pre-wrap;color:#fecaca;font-size:12px;line-height:1.5;">' +
      msg.replace(/</g, '&lt;').replace(/>/g, '&gt;') +
      '</pre></div></div>';
  }

  window.addEventListener('DOMContentLoaded', function() {
    var runtime = window.__WBX_RUNTIME__;
    if (!runtime || !runtime.React || !runtime.ReactDOMClient) {
      showFatal('Preview Runtime Unavailable', 'Could not load React runtime from ${runtimeUrl}. Refresh preview to retry.');
      return;
    }

    var React = runtime.React;
    var ReactDOMClient = runtime.ReactDOMClient;
    var Lucide = runtime.Lucide || {};

    var reactPkg = Object.assign({ __esModule: true }, React, { default: React });
    var reactDomPkg = Object.assign({ __esModule: true }, ReactDOMClient, {
      default: ReactDOMClient,
      createRoot: ReactDOMClient.createRoot,
      hydrateRoot: ReactDOMClient.hydrateRoot,
    });
    var lucidePkg = Object.assign({ __esModule: true }, Lucide, { default: Lucide });

    window.React = React;

    function customRequire(fromPath, spec) {
      if (spec === 'react') return reactPkg;
      if (spec === 'react/jsx-runtime' || spec === 'react/jsx-dev-runtime') return reactPkg;
      if (spec === 'react-dom' || spec === 'react-dom/client') return reactDomPkg;
      if (spec === 'lucide-react') return lucidePkg;
      if (spec.endsWith('.css') || spec.endsWith('.scss')) return {};

      var mapped = (resTable[fromPath] && resTable[fromPath][spec]) || null;
      if (!mapped) {
        if (modules[spec]) mapped = spec;
      }
      if (!mapped) {
        throw new Error('Cannot resolve module "' + spec + '" from "' + fromPath + '"');
      }
      if (mapped.endsWith('.css')) return {};
      return loadModule(mapped);
    }

    function loadModule(modPath) {
      if (cache[modPath]) return cache[modPath].exports;
      var code = modules[modPath];
      if (typeof code !== 'string') {
        throw new Error('Module not found: ' + modPath);
      }
      var mod = { exports: {} };
      cache[modPath] = mod;

      var fn = new Function('require', 'module', 'exports', 'React', code);
      fn(
        function(spec) { return customRequire(modPath, spec); },
        mod,
        mod.exports,
        React
      );
      return mod.exports;
    }

    try {
      var result = loadModule(entryPath);
      if (entryPath.endsWith('App.jsx') || entryPath.endsWith('App.tsx')) {
        var RootComp = result && (result.default || result);
        var container = document.getElementById('root');
        if (RootComp && container) {
          ReactDOMClient.createRoot(container).render(React.createElement(RootComp));
        }
      }
    } catch (err) {
      showFatal('React Preview Runtime Error', err);
    }
  });
})();
</script>
`;

  const srcDoc = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${pageTitle}</title>
    ${PREVIEW_TELEMETRY_SCRIPT}
    ${externalLinks}
    ${cssBlocks.join('\n    ')}
    <script src="${runtimeUrl}"></script>
  </head>
  <body>
    <div id="root"></div>
    ${bootScript}
  </body>
</html>`;

  return {
    srcDoc,
    activePage: 'index.html',
    availablePages: ['index.html'],
    compileErrors: [],
  };
}

export function buildWebsitePreview(params: {
  framework: WebsiteFramework;
  files: WebsiteFile[];
  assets?: WebsiteAsset[];
  requestedPage?: string;
  runtimeOrigin?: string;
}): PreviewBuildResult {
  const origin =
    params.runtimeOrigin ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const assets = params.assets || [];

  if (params.framework === 'react') {
    return buildReactPreview(params.files, assets, origin);
  }
  return buildHtmlPreview(params.files, assets, params.requestedPage || 'index.html');
}
