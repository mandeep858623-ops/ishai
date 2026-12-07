import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { transform } from 'sucrase';

export type WebsiteFramework = 'html' | 'react';

export interface WebsiteFile {
  path: string;
  language: string;
  content: string;
}

export interface WebsiteAsset {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  size: number;
  dataUrl: string;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ProjectValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: string[];
}

const ALLOWED_TEXT_EXT = new Set([
  'html',
  'htm',
  'css',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'json',
  'svg',
  'md',
  'txt',
  'xml',
  'webmanifest',
]);

const MAX_FILES_COUNT = 60;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;

export function sanitizeProjectPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.length > 160) return null;
  if (cleaned.includes('\0') || cleaned.startsWith('.git/') || cleaned.includes('..')) {
    return null;
  }
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((s) => s === '.' || s === '..' || s.startsWith('.'))) {
    return null;
  }
  return segments.join('/');
}

export function inferLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
      return 'css';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'jsx':
      return 'jsx';
    case 'ts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'json':
      return 'json';
    case 'svg':
      return 'svg';
    case 'md':
      return 'markdown';
    default:
      return 'text';
  }
}

export function validateWebsiteProject(
  files: WebsiteFile[],
  assets: WebsiteAsset[] = []
): ProjectValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(files) || files.length === 0) {
    return {
      valid: false,
      errors: [{ path: 'index.html', message: 'Project must include at least index.html.' }],
      warnings,
    };
  }

  if (files.length > MAX_FILES_COUNT) {
    errors.push({
      path: 'project',
      message: `Too many files (${files.length}). Maximum supported is ${MAX_FILES_COUNT}.`,
    });
  }

  let totalBytes = 0;
  let hasIndexHtml = false;
  const seenPaths = new Set<string>();

  for (const file of files) {
    const safePath = sanitizeProjectPath(file.path);
    if (!safePath) {
      errors.push({ path: String(file.path || 'unknown'), message: 'Invalid or unsafe file path.' });
      continue;
    }
    if (seenPaths.has(safePath)) {
      errors.push({ path: safePath, message: 'Duplicate file path.' });
      continue;
    }
    seenPaths.add(safePath);

    const ext = safePath.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_TEXT_EXT.has(ext)) {
      errors.push({ path: safePath, message: `Unsupported source file extension ".${ext}".` });
      continue;
    }

    const content = typeof file.content === 'string' ? file.content : '';
    totalBytes += Buffer.byteLength(content, 'utf8');

    if (safePath === 'index.html') {
      hasIndexHtml = true;
      if (!content.trim()) {
        errors.push({ path: 'index.html', message: 'index.html cannot be empty.' });
      }
    }

    if (ext === 'json') {
      try {
        JSON.parse(content);
      } catch (jsonErr: any) {
        errors.push({
          path: safePath,
          message: `Invalid JSON: ${jsonErr?.message || 'parse error'}`,
        });
      }
    }

    if (ext === 'js' || ext === 'jsx' || ext === 'ts' || ext === 'tsx' || ext === 'mjs') {
      try {
        const transforms: Array<'jsx' | 'typescript'> = [];
        if (ext === 'jsx' || ext === 'tsx') transforms.push('jsx');
        if (ext === 'ts' || ext === 'tsx') transforms.push('typescript');
        transform(content, { transforms });
      } catch (syntaxErr: any) {
        errors.push({
          path: safePath,
          message: `Syntax error: ${syntaxErr?.message || 'Failed to parse module'}`,
        });
      }
    }
  }

  for (const asset of assets) {
    if (asset?.dataUrl) {
      totalBytes += Buffer.byteLength(asset.dataUrl, 'utf8');
    }
  }

  if (!hasIndexHtml) {
    errors.push({ path: 'index.html', message: 'Entry file index.html is required.' });
  }

  if (totalBytes > MAX_TOTAL_BYTES) {
    errors.push({
      path: 'project',
      message: `Total project payload (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) exceeds 12 MB limit.`,
    });
  }

  if (files.some((f) => f.content.includes('via.placeholder.com') || f.content.includes('picsum.photos'))) {
    warnings.push('External placeholder image URLs detected; prefer uploaded assets or inline SVG graphics.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function ensureReactProjectScaffold(files: WebsiteFile[], projectName: string): WebsiteFile[] {
  const byPath = new Map<string, WebsiteFile>();
  for (const f of files) {
    const safe = sanitizeProjectPath(f.path);
    if (!safe) continue;
    byPath.set(safe, {
      path: safe,
      language: f.language || inferLanguageFromPath(safe),
      content: f.content,
    });
  }

  const hasTsx = Array.from(byPath.keys()).some((p) => p.endsWith('.tsx') || p.endsWith('.ts'));
  const entryExt = hasTsx ? 'tsx' : 'jsx';

  if (!byPath.has('package.json')) {
    const slug =
      projectName
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-|-$/g, '') || 'ishai-web-app';
    byPath.set('package.json', {
      path: 'package.json',
      language: 'json',
      content: JSON.stringify(
        {
          name: slug,
          private: true,
          version: '1.0.0',
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'vite build',
            preview: 'vite preview',
          },
          dependencies: {
            react: '^19.0.0',
            'react-dom': '^19.0.0',
            'lucide-react': '^0.475.0',
          },
          devDependencies: {
            '@vitejs/plugin-react': '^4.3.4',
            vite: '^6.1.0',
            ...(hasTsx
              ? {
                  typescript: '^5.7.3',
                  '@types/react': '^19.0.0',
                  '@types/react-dom': '^19.0.0',
                }
              : {}),
          },
        },
        null,
        2
      ),
    });
  }

  if (!byPath.has('vite.config.mjs') && !byPath.has('vite.config.js') && !byPath.has('vite.config.ts')) {
    byPath.set('vite.config.mjs', {
      path: 'vite.config.mjs',
      language: 'javascript',
      content: `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`,
    });
  }

  if (!byPath.has('src/main.tsx') && !byPath.has('src/main.jsx')) {
    const appExists = byPath.has('src/App.tsx') || byPath.has('src/App.jsx');
    const appImport = byPath.has('src/App.tsx')
      ? './App.tsx'
      : appExists
      ? './App.jsx'
      : `./App.${entryExt}`;
    const cssImport = byPath.has('src/styles.css')
      ? `import './styles.css';\n`
      : byPath.has('src/index.css')
      ? `import './index.css';\n`
      : '';

    byPath.set(`src/main.${entryExt}`, {
      path: `src/main.${entryExt}`,
      language: entryExt,
      content: `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '${appImport.replace(/\.(jsx|tsx)$/, '')}';
${cssImport}
const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
`,
    });
  }

  const mainFile = byPath.has('src/main.tsx') ? '/src/main.tsx' : '/src/main.jsx';
  if (!byPath.has('index.html')) {
    byPath.set('index.html', {
      path: 'index.html',
      language: 'html',
      content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${projectName}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="${mainFile}"></script>
  </body>
</html>
`,
    });
  } else {
    const html = byPath.get('index.html')!;
    if (!html.content.includes('/src/main')) {
      html.content = html.content.replace(
        '</body>',
        `  <script type="module" src="${mainFile}"></script>\n  </body>`
      );
    }
  }

  return Array.from(byPath.values());
}

export async function generateWebsiteProject(
  ai: GoogleGenAI,
  params: {
    prompt: string;
    frameworkPreference?: 'auto' | 'react' | 'html';
    assets?: Array<{ name: string; path: string; mimeType: string }>;
  }
): Promise<{
  name: string;
  description: string;
  framework: WebsiteFramework;
  files: WebsiteFile[];
  summary: string;
}> {
  const prompt = (params.prompt || '').trim();
  if (!prompt || prompt.length < 4) {
    throw new Error('Please describe the website you want to build (at least 4 characters).');
  }
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const frameworkChoice =
    params.frameworkPreference === 'react'
      ? 'react'
      : params.frameworkPreference === 'html'
      ? 'html'
      : 'react';

  const assetListText =
    params.assets && params.assets.length > 0
      ? `Uploaded user assets available in the project (reference them using their exact relative paths like "${params.assets[0].path}"):\n${params.assets
          .map((a) => `- ${a.path} (${a.mimeType}, name: ${a.name})`)
          .join('\n')}`
      : 'No uploaded binary assets yet. Use crisp custom inline SVG illustrations, CSS gradients, or clean typographic visuals—never use broken placeholder URLs like unsplash.com or via.placeholder.com.';

  const systemInstruction = `You are Website Builder X inside ISHAI, an expert full-stack web designer and frontend engineer.
Generate a complete, genuinely working, multi-file ${frameworkChoice === 'react' ? 'React + Vite' : 'Multi-Page HTML + CSS + JavaScript'} website from the user's request.

DESIGN & ENGINEERING RULES:
1. Visual quality: Create a refined, distinctive, human-crafted design matching the subject domain (clear typography, balanced 60-30-10 color hierarchy, responsive layout for desktop/tablet/mobile, accessible contrast, crisp spacing). Never add decorative pulsing dots next to headings or fake telemetry tickers.
2. Working interactivity: Every button, navigation link, tab, modal, filter, drawer, and form must actually work! Include realistic interactive forms with validation and user feedback, responsive mobile menu drawer, and multi-page or multi-view navigation.
3. Dependencies & Imports (VERY IMPORTANT for preview + Vercel production builds):
   ${
     frameworkChoice === 'react'
       ? `- Framework MUST be "react".
   - Provide clean files: "index.html" (with <div id="root"></div> and <script type="module" src="/src/main.jsx"></script>), "package.json" (with dependencies: react ^19.0.0, react-dom ^19.0.0, lucide-react ^0.475.0; devDependencies: vite ^6.1.0, @vitejs/plugin-react ^4.3.4), "vite.config.mjs", "src/main.jsx" (or .tsx), "src/App.jsx" (or .tsx), "src/styles.css" (pure CSS3 with custom properties, grid/flexbox, transitions, media queries—do NOT require Tailwind build plugins so CSS always renders identically in both browser preview and Vercel Vite builds!), plus modular components under "src/components/*.jsx".
   - Only import packages from: "react", "react-dom", "react-dom/client", "lucide-react", and relative local files ("./components/...", "./styles.css"). Do NOT import external npm libraries not in package.json.`
       : `- Framework MUST be "html".
   - Provide clean files: "index.html", optional linked subpages (e.g., "about.html", "contact.html" if multi-page), "styles.css", and "script.js".
   - Link <link rel="stylesheet" href="styles.css"> and <script src="script.js" defer></script> cleanly.`
   }
4. ${assetListText}
5. Return strictly valid JSON matching the schema. Code must compile cleanly with zero syntax errors.`;

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `Create a complete, working website for this prompt:\n\n${prompt}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: 'Short human-readable project name (2-5 words)' },
              description: { type: Type.STRING, description: 'Concise 1-sentence summary of the website' },
              framework: { type: Type.STRING, enum: ['react', 'html'] },
              summary: { type: Type.STRING, description: 'What was built and key interactive features' },
              files: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    language: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                  required: ['path', 'content'],
                },
              },
            },
            required: ['name', 'description', 'framework', 'summary', 'files'],
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) continue;

      const parsed = JSON.parse(rawText);
      const framework: WebsiteFramework = parsed.framework === 'html' ? 'html' : 'react';
      let files: WebsiteFile[] = Array.isArray(parsed.files)
        ? parsed.files
            .map((f: any) => {
              const safe = sanitizeProjectPath(f?.path);
              if (!safe) return null;
              return {
                path: safe,
                language: f.language || inferLanguageFromPath(safe),
                content: String(f.content || ''),
              };
            })
            .filter(Boolean) as WebsiteFile[]
        : [];

      if (framework === 'react') {
        files = ensureReactProjectScaffold(files, parsed.name || 'Website Project');
      }

      const validation = validateWebsiteProject(files);
      if (!validation.valid) {
        lastError = new Error(validation.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
        continue;
      }

      return {
        name: String(parsed.name || 'Untitled Website').slice(0, 100),
        description: String(parsed.description || prompt.slice(0, 140)).slice(0, 500),
        framework,
        files,
        summary: String(parsed.summary || 'Website generated successfully.'),
      };
    } catch (err: any) {
      lastError = err;
      console.warn(`[WebsiteBuilderX] Generate failed on model ${model}:`, err?.message || err);
    }
  }

  throw new Error(
    lastError?.message || 'AI website generation failed. Please check GEMINI_API_KEY and try again.'
  );
}

export async function editWebsiteProject(
  ai: GoogleGenAI,
  params: {
    instruction: string;
    framework: WebsiteFramework;
    files: WebsiteFile[];
    assets?: Array<{ name: string; path: string; mimeType: string }>;
    runtimeErrors?: string[];
  }
): Promise<{
  summary: string;
  editedPaths: string[];
  deletedPaths: string[];
  updatedFiles: WebsiteFile[];
  files: WebsiteFile[];
}> {
  const instruction = (params.instruction || '').trim();
  if (!instruction) {
    throw new Error('Please enter an editing instruction.');
  }
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!Array.isArray(params.files) || params.files.length === 0) {
    throw new Error('Cannot edit an empty project.');
  }

  const projectContext = params.files
    .map((f) => `--- FILE: ${f.path} (${f.language}) ---\n${f.content}\n`)
    .join('\n');

  const assetsContext =
    params.assets && params.assets.length > 0
      ? `\nAvailable project assets:\n${params.assets.map((a) => `- ${a.path} (${a.mimeType})`).join('\n')}`
      : '';

  const errorsContext =
    params.runtimeErrors && params.runtimeErrors.length > 0
      ? `\nRecent Preview / Syntax Errors to Fix:\n${params.runtimeErrors.join('\n')}`
      : '';

  const systemInstruction = `You are Website Builder X's incremental code editor inside ISHAI.
Inspect the existing project files carefully and apply ONLY the targeted changes needed to fulfill the user's request.
- Do NOT unnecessarily rewrite untouched files.
- Return ONLY the files you created or modified in "updatedFiles" (with their COMPLETE updated file contents—never partial diffs or ellipses "// ...rest").
- List any files that should be removed in "deletedPaths" (empty array if none).
- Keep the existing framework ("${params.framework}") intact and keep imports consistent with "react", "react-dom", "lucide-react", and local relative files.
- Ensure every modified JS/JSX/TS/TSX/JSON/HTML/CSS file is syntactically valid and immediately runnable.`;

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: `EXISTING PROJECT FILES:\n${projectContext}${assetsContext}${errorsContext}\n\nUSER EDIT INSTRUCTION:\n${instruction}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING, description: 'Clear description of edits made' },
              updatedFiles: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    language: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                  required: ['path', 'content'],
                },
              },
              deletedPaths: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['summary', 'updatedFiles', 'deletedPaths'],
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) continue;

      const parsed = JSON.parse(rawText);
      const updatedMap = new Map<string, WebsiteFile>();
      for (const existing of params.files) {
        const safe = sanitizeProjectPath(existing.path);
        if (safe) {
          updatedMap.set(safe, {
            path: safe,
            language: existing.language || inferLanguageFromPath(safe),
            content: existing.content,
          });
        }
      }

      const deletedPaths: string[] = [];
      if (Array.isArray(parsed.deletedPaths)) {
        for (const p of parsed.deletedPaths) {
          const safe = sanitizeProjectPath(p);
          if (safe && safe !== 'index.html' && updatedMap.has(safe)) {
            updatedMap.delete(safe);
            deletedPaths.push(safe);
          }
        }
      }

      const editedPaths: string[] = [];
      const appliedUpdatedFiles: WebsiteFile[] = [];
      if (Array.isArray(parsed.updatedFiles)) {
        for (const f of parsed.updatedFiles) {
          const safe = sanitizeProjectPath(f?.path);
          if (!safe) continue;
          const nextFile: WebsiteFile = {
            path: safe,
            language: f.language || inferLanguageFromPath(safe),
            content: String(f.content || ''),
          };
          updatedMap.set(safe, nextFile);
          editedPaths.push(safe);
          appliedUpdatedFiles.push(nextFile);
        }
      }

      let mergedFiles = Array.from(updatedMap.values());
      if (params.framework === 'react') {
        mergedFiles = ensureReactProjectScaffold(mergedFiles, 'Website Project');
      }

      const validation = validateWebsiteProject(mergedFiles);
      if (!validation.valid) {
        lastError = new Error(validation.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
        continue;
      }

      return {
        summary: String(parsed.summary || 'Applied requested edits.'),
        editedPaths,
        deletedPaths,
        updatedFiles: appliedUpdatedFiles,
        files: mergedFiles,
      };
    } catch (err: any) {
      lastError = err;
      console.warn(`[WebsiteBuilderX] Edit failed on model ${model}:`, err?.message || err);
    }
  }

  throw new Error(lastError?.message || 'AI edit failed. Please refine your prompt and try again.');
}

export async function getVercelConnectionStatus() {
  const token = (process.env.VERCEL_TOKEN || '').trim();
  const teamId = (process.env.VERCEL_TEAM_ID || '').trim();

  if (!token) {
    return {
      configured: false,
      connected: false,
      freeFirst: true,
      planHint: 'hobby',
      teamConfigured: false,
      missingEnvVars: ['VERCEL_TOKEN'],
      message:
        'VERCEL_TOKEN is not configured in the backend environment. Add your Vercel Personal Access Token in Settings → Secrets to enable real one-click publishing.',
    };
  }

  try {
    const userRes = await fetch('https://api.vercel.com/v2/user', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data = (await userRes.json().catch(() => ({}))) as any;

    if (!userRes.ok) {
      return {
        configured: true,
        connected: false,
        freeFirst: true,
        planHint: teamId ? 'team' : 'hobby',
        teamConfigured: Boolean(teamId),
        missingEnvVars: [],
        message: data?.error?.message || `Vercel authentication failed (HTTP ${userRes.status}).`,
      };
    }

    const user = data?.user || data;
    return {
      configured: true,
      connected: true,
      freeFirst: true,
      planHint: teamId ? 'team' : 'hobby',
      teamConfigured: Boolean(teamId),
      username: user?.username || '',
      name: user?.name || user?.username || 'Vercel User',
      email: user?.email || '',
      missingEnvVars: [],
      message: teamId
        ? 'Connected to Vercel with Team ID configured.'
        : 'Connected to your personal Vercel account (Free Hobby eligible).',
    };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      freeFirst: true,
      planHint: teamId ? 'team' : 'hobby',
      teamConfigured: Boolean(teamId),
      missingEnvVars: [],
      message: `Unable to reach Vercel API: ${err?.message || 'network error'}`,
    };
  }
}

function makeVercelProjectSlug(rawSlug: string, ownerUid: string): string {
  const base =
    (rawSlug || 'site')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 38) || 'site';
  const uidSuffix = crypto.createHash('sha1').update(ownerUid).digest('hex').slice(0, 6);
  return `ishai-${base}-${uidSuffix}`.slice(0, 52);
}

export async function deployProjectToVercel(params: {
  ownerUid: string;
  projectName: string;
  projectSlug: string;
  existingVercelProjectName?: string;
  framework: WebsiteFramework;
  files: WebsiteFile[];
  assets?: WebsiteAsset[];
  target?: 'production' | 'preview';
}) {
  const token = (process.env.VERCEL_TOKEN || '').trim();
  const teamId = (process.env.VERCEL_TEAM_ID || '').trim();

  if (!token) {
    throw new Error(
      'VERCEL_TOKEN is not configured in server environment variables. Real deployment requires a Vercel Personal Access Token.'
    );
  }

  let deployFiles = [...params.files];
  if (params.framework === 'react') {
    deployFiles = ensureReactProjectScaffold(deployFiles, params.projectName);
  }

  const validation = validateWebsiteProject(deployFiles, params.assets || []);
  if (!validation.valid) {
    throw new Error(
      `Pre-publish validation failed: ${validation.errors.map((e) => `${e.path} (${e.message})`).join('; ')}`
    );
  }

  const vercelFiles: Array<{ file: string; data: string; encoding: 'utf-8' | 'base64' }> = [];

  for (const f of deployFiles) {
    const safePath = sanitizeProjectPath(f.path);
    if (!safePath) continue;
    vercelFiles.push({
      file: safePath,
      data: f.content,
      encoding: 'utf-8',
    });
  }

  for (const asset of params.assets || []) {
    const safeAssetPath = sanitizeProjectPath(asset.path);
    if (!safeAssetPath || !asset.dataUrl) continue;
    const match = asset.dataUrl.match(/^data:[^;]+;base64,(.+)$/);
    if (!match) continue;
    const base64Data = match[1];
    const targetPath =
      params.framework === 'react' && !safeAssetPath.startsWith('public/')
        ? `public/${safeAssetPath}`
        : safeAssetPath;
    vercelFiles.push({
      file: targetPath,
      data: base64Data,
      encoding: 'base64',
    });
  }

  if (params.framework === 'react' && !vercelFiles.some((f) => f.file === 'vercel.json')) {
    vercelFiles.push({
      file: 'vercel.json',
      data: JSON.stringify(
        {
          rewrites: [{ source: '/(.*)', destination: '/index.html' }],
        },
        null,
        2
      ),
      encoding: 'utf-8',
    });
  }

  const vercelProjectName =
    (params.existingVercelProjectName || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 52) ||
    makeVercelProjectSlug(params.projectSlug || params.projectName, params.ownerUid);

  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
  const endpoint = `https://api.vercel.com/v13/deployments${query}`;

  const payload = {
    name: vercelProjectName,
    files: vercelFiles,
    target: params.target === 'preview' ? undefined : 'production',
    projectSettings:
      params.framework === 'react'
        ? {
            framework: 'vite',
            buildCommand: 'npm run build',
            outputDirectory: 'dist',
            installCommand: 'npm install',
          }
        : {
            framework: null,
            buildCommand: null,
            outputDirectory: '.',
          },
  };

  const deployRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await deployRes.json().catch(() => ({}))) as any;
  if (!deployRes.ok) {
    const errMsg = data?.error?.message || `Vercel deployment rejected (HTTP ${deployRes.status}).`;
    throw new Error(errMsg);
  }

  const normalizedUrl = data?.url ? `https://${String(data.url).replace(/^https?:\/\//, '')}` : '';
  const aliasUrl =
    Array.isArray(data?.alias) && data.alias.length > 0
      ? `https://${String(data.alias[0]).replace(/^https?:\/\//, '')}`
      : normalizedUrl;

  return {
    vercelDeploymentId: String(data.id),
    vercelProjectId: String(data.projectId || ''),
    vercelProjectName: String(data.name || vercelProjectName),
    url: aliasUrl || normalizedUrl,
    deploymentUrl: normalizedUrl,
    inspectorUrl: String(data.inspectorUrl || ''),
    status: String(data.readyState || data.status || 'QUEUED').toUpperCase(),
    target: params.target === 'preview' ? 'preview' : 'production',
  };
}

export async function getVercelDeploymentStatus(deploymentId: string) {
  const token = (process.env.VERCEL_TOKEN || '').trim();
  const teamId = (process.env.VERCEL_TEAM_ID || '').trim();

  if (!token) {
    throw new Error('VERCEL_TOKEN is not configured on the server.');
  }

  const cleanId = encodeURIComponent(deploymentId.trim());
  const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';

  const [depRes, eventsRes] = await Promise.all([
    fetch(`https://api.vercel.com/v13/deployments/${cleanId}${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    fetch(
      `https://api.vercel.com/v2/deployments/${cleanId}/events?limit=80${teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    ).catch(() => null),
  ]);

  const depData = (await depRes.json().catch(() => ({}))) as any;
  if (!depRes.ok) {
    throw new Error(depData?.error?.message || `Failed to query Vercel deployment (HTTP ${depRes.status}).`);
  }

  let logs: Array<{ timestamp: number; type: string; text: string }> = [];
  if (eventsRes && eventsRes.ok) {
    const rawEvents = await eventsRes.json().catch(() => []);
    if (Array.isArray(rawEvents)) {
      logs = rawEvents
        .map((ev: any) => ({
          timestamp: Number(ev.created || ev.date || Date.now()),
          type: String(ev.type || 'stdout'),
          text: String(ev?.payload?.text || ev?.text || ev?.payload?.info?.name || '').trim(),
        }))
        .filter((l) => l.text.length > 0);
    }
  }

  const readyState = String(depData.readyState || depData.status || 'QUEUED').toUpperCase();
  const rawUrl = depData?.url ? `https://${String(depData.url).replace(/^https?:\/\//, '')}` : '';
  const aliasUrl =
    Array.isArray(depData?.alias) && depData.alias.length > 0
      ? `https://${String(depData.alias[0]).replace(/^https?:\/\//, '')}`
      : rawUrl;

  return {
    vercelDeploymentId: String(depData.id || deploymentId),
    vercelProjectId: String(depData.projectId || ''),
    vercelProjectName: String(depData.name || ''),
    status: readyState,
    url: readyState === 'READY' ? aliasUrl || rawUrl : rawUrl,
    inspectorUrl: String(depData.inspectorUrl || ''),
    errorMessage: depData?.errorMessage || depData?.error?.message || '',
    logs,
  };
}
