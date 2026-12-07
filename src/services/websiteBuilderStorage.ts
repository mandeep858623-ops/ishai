import JSZip from 'jszip';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';

export type WebsiteFramework = 'react' | 'html';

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

export interface WebsiteBuilderProject {
  id: string;
  ownerUid: string;
  name: string;
  description: string;
  framework: WebsiteFramework;
  files: WebsiteFile[];
  assets: WebsiteAsset[];
  vercelProjectId?: string;
  vercelProjectName?: string;
  publishedUrl?: string;
  lastDeploymentId?: string;
  lastDeploymentStatus?: 'QUEUED' | 'BUILDING' | 'READY' | 'ERROR' | 'CANCELED';
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteBuilderVersion {
  id: string;
  projectId: string;
  ownerUid: string;
  label: string;
  prompt?: string;
  files: WebsiteFile[];
  createdAt: string;
}

export interface WebsiteBuilderDeployment {
  id: string;
  projectId: string;
  ownerUid: string;
  vercelDeploymentId: string;
  vercelProjectName: string;
  url: string;
  inspectorUrl?: string;
  status: 'QUEUED' | 'BUILDING' | 'READY' | 'ERROR' | 'CANCELED';
  target: 'production' | 'preview';
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

const PROJECTS_COLLECTION = 'website_builder_projects';
const MAX_FIRESTORE_DOC_BYTES = 920 * 1024;

function getLocalStorageKey(uid: string): string {
  return `ishai_wbx_projects_v1_${uid}`;
}

function getLocalVersionsKey(uid: string, projectId: string): string {
  return `ishai_wbx_versions_v1_${uid}_${projectId}`;
}

function getLocalDeploymentsKey(uid: string, projectId: string): string {
  return `ishai_wbx_deployments_v1_${uid}_${projectId}`;
}

function hasActiveFirebaseSession(uid: string): boolean {
  return Boolean(uid && auth.currentUser && auth.currentUser.uid === uid && !auth.currentUser.isAnonymous);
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

export function sanitizeProjectPath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.length > 160 || cleaned.includes('\0') || cleaned.includes('..')) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.some((s) => s === '.' || s === '..' || s.startsWith('.'))) return null;
  return segments.join('/');
}

export function createStarterProject(
  ownerUid: string,
  framework: WebsiteFramework,
  name = 'Untitled Website',
  description = 'Custom web application built in Website Builder X'
): WebsiteBuilderProject {
  const now = new Date().toISOString();
  const id = `wbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (framework === 'html') {
    return {
      id,
      ownerUid,
      name,
      description,
      framework: 'html',
      assets: [],
      createdAt: now,
      updatedAt: now,
      files: [
        {
          path: 'index.html',
          language: 'html',
          content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header class="navbar">
      <div class="container nav-inner">
        <a href="index.html" class="brand">${name}</a>
        <nav class="nav-links">
          <a href="index.html" class="active">Home</a>
          <a href="about.html">About</a>
          <a href="#contact">Contact</a>
        </nav>
      </div>
    </header>

    <main class="container hero">
      <p class="eyebrow">Built with Website Builder X</p>
      <h1>Ship fast, polished web experiences directly from ISHAI.</h1>
      <p class="lead">
        Edit HTML, CSS, and JavaScript side by side with live preview, AI editing, and one-click cloud publishing.
      </p>
      <div class="actions">
        <a href="#contact" class="btn-primary">Get in Touch</a>
        <a href="about.html" class="btn-secondary">Learn More</a>
      </div>
    </main>

    <section id="contact" class="container card">
      <h2>Send a Message</h2>
      <form id="contact-form" class="contact-form">
        <input type="text" name="name" placeholder="Your name" required />
        <input type="email" name="email" placeholder="you@example.com" required />
        <textarea name="message" rows="3" placeholder="Tell us about your project..." required></textarea>
        <button type="submit" class="btn-primary">Send Message</button>
      </form>
      <p id="form-status" class="status-text" aria-live="polite"></p>
    </section>

    <script src="script.js" defer></script>
  </body>
</html>
`,
        },
        {
          path: 'about.html',
          language: 'html',
          content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>About — ${name}</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header class="navbar">
      <div class="container nav-inner">
        <a href="index.html" class="brand">${name}</a>
        <nav class="nav-links">
          <a href="index.html">Home</a>
          <a href="about.html" class="active">About</a>
        </nav>
      </div>
    </header>

    <main class="container hero">
      <p class="eyebrow">Multi-page Support</p>
      <h1>About ${name}</h1>
      <p class="lead">
        This starter includes real multi-page links, responsive CSS layout, and interactive JavaScript handlers.
      </p>
      <div class="actions">
        <a href="index.html" class="btn-primary">Back to Home</a>
      </div>
    </main>
  </body>
</html>
`,
        },
        {
          path: 'styles.css',
          language: 'css',
          content: `:root {
  --bg: #0b1120;
  --surface: #111827;
  --border: #1e293b;
  --text: #f8fafc;
  --muted: #94a3b8;
  --accent: #10b981;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.6;
}
.container {
  max-width: 980px;
  margin: 0 auto;
  padding: 0 20px;
}
.navbar {
  border-bottom: 1px solid var(--border);
  background: rgba(11, 17, 32, 0.9);
  position: sticky;
  top: 0;
}
.nav-inner {
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.brand {
  color: var(--text);
  font-weight: 700;
  text-decoration: none;
  font-size: 1.1rem;
}
.nav-links {
  display: flex;
  gap: 20px;
}
.nav-links a {
  color: var(--muted);
  text-decoration: none;
  font-size: 0.95rem;
}
.nav-links a:hover, .nav-links a.active {
  color: var(--accent);
}
.hero {
  padding: 64px 20px 40px;
}
.eyebrow {
  color: var(--accent);
  font-size: 0.85rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
h1 {
  font-size: clamp(2rem, 4vw, 3.2rem);
  line-height: 1.15;
  margin: 12px 0;
}
.lead {
  color: var(--muted);
  max-width: 640px;
  font-size: 1.05rem;
}
.actions {
  display: flex;
  gap: 12px;
  margin-top: 24px;
  flex-wrap: wrap;
}
.btn-primary, .btn-secondary {
  display: inline-block;
  padding: 10px 18px;
  border-radius: 8px;
  font-weight: 600;
  text-decoration: none;
  border: none;
  cursor: pointer;
}
.btn-primary {
  background: var(--accent);
  color: #052e16;
}
.btn-secondary {
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--border);
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 28px;
  margin-bottom: 64px;
}
.contact-form {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}
.contact-form input, .contact-form textarea {
  width: 100%;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  color: var(--text);
  font: inherit;
}
.status-text {
  color: var(--accent);
  font-size: 0.9rem;
  min-height: 20px;
}
`,
        },
        {
          path: 'script.js',
          language: 'javascript',
          content: `document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('contact-form');
  const status = document.getElementById('form-status');
  if (form && status) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const sender = data.get('name') || 'Friend';
      status.textContent = \`Thanks, \${sender}! Your message has been received.\`;
      form.reset();
    });
  }
});
`,
        },
      ],
    };
  }

  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') || 'ishai-web-app';

  return {
    id,
    ownerUid,
    name,
    description,
    framework: 'react',
    assets: [],
    createdAt: now,
    updatedAt: now,
    files: [
      {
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
            },
          },
          null,
          2
        ),
      },
      {
        path: 'vite.config.mjs',
        language: 'javascript',
        content: `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
`,
      },
      {
        path: 'index.html',
        language: 'html',
        content: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
      },
      {
        path: 'src/styles.css',
        language: 'css',
        content: `:root {
  --bg: #090d16;
  --panel: #111827;
  --border: #1e293b;
  --text: #f8fafc;
  --muted: #94a3b8;
  --accent: #38bdf8;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
}
.page {
  min-height: 100vh;
  max-width: 1040px;
  margin: 0 auto;
  padding: 32px 20px;
}
.nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 24px;
  border-bottom: 1px solid var(--border);
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 700;
  font-size: 1.1rem;
}
.tabs {
  display: flex;
  gap: 8px;
}
.tab {
  background: transparent;
  border: 1px solid var(--border);
  color: var(--muted);
  padding: 8px 14px;
  border-radius: 8px;
  cursor: pointer;
  font-weight: 600;
}
.tab.active {
  background: var(--accent);
  color: #082f49;
  border-color: var(--accent);
}
.hero {
  padding: 48px 0 32px;
}
.hero h1 {
  font-size: clamp(2rem, 4vw, 3.1rem);
  margin: 0 0 12px;
  line-height: 1.15;
}
.hero p {
  color: var(--muted);
  max-width: 620px;
  font-size: 1.05rem;
  line-height: 1.6;
}
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px;
  margin-top: 24px;
}
.card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 20px;
}
.card h3 { margin: 10px 0 6px; font-size: 1.05rem; }
.card p { margin: 0; color: var(--muted); font-size: 0.92rem; line-height: 1.5; }
`,
      },
      {
        path: 'src/App.jsx',
        language: 'jsx',
        content: `import React, { useState } from 'react';
import { Globe, Layers, Rocket } from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');

  return (
    <div className="page">
      <header className="nav">
        <div className="brand">
          <Globe size={20} color="#38bdf8" />
          <span>${name}</span>
        </div>
        <div className="tabs">
          <button
            className={activeTab === 'overview' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          <button
            className={activeTab === 'features' ? 'tab active' : 'tab'}
            onClick={() => setActiveTab('features')}
          >
            Features
          </button>
        </div>
      </header>

      <main className="hero">
        {activeTab === 'overview' ? (
          <>
            <h1>Ready to design, edit, and deploy.</h1>
            <p>
              Use natural-language prompts on the left to customize components, add pages, refine colors,
              or publish live with Vercel.
            </p>
          </>
        ) : (
          <div className="card-grid">
            <div className="card">
              <Layers size={20} color="#38bdf8" />
              <h3>Modular React</h3>
              <p>Split components cleanly across src/components and edit any file live.</p>
            </div>
            <div className="card">
              <Rocket size={20} color="#34d399" />
              <h3>Production Ready</h3>
              <p>Built cleanly with Vite and ready for instant cloud hosting.</p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
`,
      },
      {
        path: 'src/main.jsx',
        language: 'jsx',
        content: `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
`,
      },
    ],
  };
}

function readLocalProjects(uid: string): WebsiteBuilderProject[] {
  try {
    const raw = localStorage.getItem(getLocalStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalProjects(uid: string, projects: WebsiteBuilderProject[]): void {
  try {
    localStorage.setItem(getLocalStorageKey(uid), JSON.stringify(projects));
  } catch (err) {
    console.warn('[WebsiteBuilderX] Failed caching projects locally:', err);
  }
}

function upsertLocalProject(uid: string, project: WebsiteBuilderProject): void {
  const existing = readLocalProjects(uid).filter((p) => p.id !== project.id);
  writeLocalProjects(uid, [project, ...existing]);
}

function removeLocalProject(uid: string, projectId: string): void {
  const next = readLocalProjects(uid).filter((p) => p.id !== projectId);
  writeLocalProjects(uid, next);
}

export async function loadUserWebsiteProjects(uid: string): Promise<WebsiteBuilderProject[]> {
  if (!uid) return [];
  const localProjects = readLocalProjects(uid);

  if (!hasActiveFirebaseSession(uid)) {
    return localProjects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION),
      where('ownerUid', '==', uid),
      orderBy('updatedAt', 'desc')
    );
    const snap = await getDocs(q);
    const remoteProjects = snap.docs.map((d) => ({
      ...(d.data() as WebsiteBuilderProject),
      id: d.id,
    }));

    const byId = new Map<string, WebsiteBuilderProject>();
    for (const p of localProjects) byId.set(p.id, p);
    for (const p of remoteProjects) byId.set(p.id, p);

    const merged = Array.from(byId.values()).sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );
    writeLocalProjects(uid, merged);
    return merged;
  } catch {
    try {
      const qFallback = query(collection(db, PROJECTS_COLLECTION), where('ownerUid', '==', uid));
      const snap = await getDocs(qFallback);
      const remoteProjects = snap.docs.map((d) => ({
        ...(d.data() as WebsiteBuilderProject),
        id: d.id,
      }));
      const merged = remoteProjects.sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
      writeLocalProjects(uid, merged);
      return merged;
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, PROJECTS_COLLECTION);
      return localProjects;
    }
  }
}

export async function saveWebsiteProject(
  project: WebsiteBuilderProject,
  options?: { saveVersionLabel?: string; prompt?: string }
): Promise<WebsiteBuilderProject> {
  const now = new Date().toISOString();
  const normalized: WebsiteBuilderProject = {
    ...project,
    updatedAt: now,
    createdAt: project.createdAt || now,
  };

  upsertLocalProject(normalized.ownerUid, normalized);

  if (options?.saveVersionLabel) {
    await saveProjectVersionSnapshot(normalized, options.saveVersionLabel, options.prompt);
  }

  if (!hasActiveFirebaseSession(normalized.ownerUid)) {
    return normalized;
  }

  const serializedSize = new TextEncoder().encode(JSON.stringify(normalized)).length;
  if (serializedSize > MAX_FIRESTORE_DOC_BYTES) {
    throw new Error(
      `Project size (${Math.round(serializedSize / 1024)} KB) exceeds cloud storage limit (920 KB). Remove or compress large uploaded images before saving to cloud.`
    );
  }

  const docPath = `${PROJECTS_COLLECTION}/${normalized.id}`;
  try {
    await setDoc(doc(db, PROJECTS_COLLECTION, normalized.id), normalized, { merge: true });
    return normalized;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
    return normalized;
  }
}

export async function deleteWebsiteProject(uid: string, projectId: string): Promise<void> {
  removeLocalProject(uid, projectId);
  if (!hasActiveFirebaseSession(uid)) return;

  const docPath = `${PROJECTS_COLLECTION}/${projectId}`;
  try {
    await deleteDoc(doc(db, PROJECTS_COLLECTION, projectId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, docPath);
  }
}

export async function saveProjectVersionSnapshot(
  project: WebsiteBuilderProject,
  label: string,
  prompt?: string
): Promise<WebsiteBuilderVersion> {
  const now = new Date().toISOString();
  const version: WebsiteBuilderVersion = {
    id: `ver_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    projectId: project.id,
    ownerUid: project.ownerUid,
    label: label.slice(0, 120),
    ...(prompt ? { prompt: prompt.slice(0, 600) } : {}),
    files: project.files.map((f) => ({ ...f })),
    createdAt: now,
  };

  try {
    const key = getLocalVersionsKey(project.ownerUid, project.id);
    const existingRaw = localStorage.getItem(key);
    const existing: WebsiteBuilderVersion[] = existingRaw ? JSON.parse(existingRaw) : [];
    const next = [version, ...existing].slice(0, 25);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}

  if (!hasActiveFirebaseSession(project.ownerUid)) {
    return version;
  }

  const verSize = new TextEncoder().encode(JSON.stringify(version)).length;
  if (verSize > MAX_FIRESTORE_DOC_BYTES) {
    return version;
  }

  const colPath = `${PROJECTS_COLLECTION}/${project.id}/versions/${version.id}`;
  try {
    await setDoc(doc(db, PROJECTS_COLLECTION, project.id, 'versions', version.id), version);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colPath);
  }
  return version;
}

export async function loadProjectVersions(
  uid: string,
  projectId: string
): Promise<WebsiteBuilderVersion[]> {
  let localVersions: WebsiteBuilderVersion[] = [];
  try {
    const raw = localStorage.getItem(getLocalVersionsKey(uid, projectId));
    if (raw) localVersions = JSON.parse(raw);
  } catch {}

  if (!hasActiveFirebaseSession(uid)) {
    return localVersions;
  }

  const colPath = `${PROJECTS_COLLECTION}/${projectId}/versions`;
  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION, projectId, 'versions'),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    const remote = snap.docs.map((d) => ({
      ...(d.data() as WebsiteBuilderVersion),
      id: d.id,
    }));
    const byId = new Map<string, WebsiteBuilderVersion>();
    for (const v of localVersions) byId.set(v.id, v);
    for (const v of remote) byId.set(v.id, v);
    return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    console.warn(`[WebsiteBuilderX] Failed loading versions for ${colPath}:`, err);
    return localVersions;
  }
}

export async function saveProjectDeploymentRecord(
  deployment: WebsiteBuilderDeployment
): Promise<WebsiteBuilderDeployment> {
  try {
    const key = getLocalDeploymentsKey(deployment.ownerUid, deployment.projectId);
    const raw = localStorage.getItem(key);
    const existing: WebsiteBuilderDeployment[] = raw ? JSON.parse(raw) : [];
    const next = [deployment, ...existing.filter((d) => d.id !== deployment.id)].slice(0, 30);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}

  if (!hasActiveFirebaseSession(deployment.ownerUid)) {
    return deployment;
  }

  const docPath = `${PROJECTS_COLLECTION}/${deployment.projectId}/deployments/${deployment.id}`;
  try {
    await setDoc(
      doc(db, PROJECTS_COLLECTION, deployment.projectId, 'deployments', deployment.id),
      deployment,
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
  return deployment;
}

export async function loadProjectDeployments(
  uid: string,
  projectId: string
): Promise<WebsiteBuilderDeployment[]> {
  let localList: WebsiteBuilderDeployment[] = [];
  try {
    const raw = localStorage.getItem(getLocalDeploymentsKey(uid, projectId));
    if (raw) localList = JSON.parse(raw);
  } catch {}

  if (!hasActiveFirebaseSession(uid)) {
    return localList;
  }

  const colPath = `${PROJECTS_COLLECTION}/${projectId}/deployments`;
  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION, projectId, 'deployments'),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    const remote = snap.docs.map((d) => ({
      ...(d.data() as WebsiteBuilderDeployment),
      id: d.id,
    }));
    const byId = new Map<string, WebsiteBuilderDeployment>();
    for (const d of localList) byId.set(d.id, d);
    for (const d of remote) byId.set(d.id, d);
    return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    console.warn(`[WebsiteBuilderX] Failed loading deployments for ${colPath}:`, err);
    return localList;
  }
}

export async function exportProjectAsZip(project: WebsiteBuilderProject): Promise<void> {
  const zip = new JSZip();

  for (const file of project.files) {
    const safePath = sanitizeProjectPath(file.path);
    if (!safePath) continue;
    zip.file(safePath, file.content);
  }

  for (const asset of project.assets || []) {
    const safePath = sanitizeProjectPath(asset.path);
    if (!safePath || !asset.dataUrl) continue;
    const match = asset.dataUrl.match(/^data:[^;]+;base64,(.+)$/);
    if (!match) continue;
    const targetPath =
      project.framework === 'react' && !safePath.startsWith('public/')
        ? `public/${safePath}`
        : safePath;
    zip.file(targetPath, match[1], { base64: true });
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const slug =
    project.name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '') || 'website-project';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const TEXT_EXTENSIONS = new Set([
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
]);

const IMAGE_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
};

export async function importProjectFromZip(
  file: File,
  ownerUid: string
): Promise<WebsiteBuilderProject> {
  const zip = await JSZip.loadAsync(file);
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);

  const rawPaths = entries
    .map((e) => e.name.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((p) => !p.startsWith('__MACOSX/') && !p.includes('/node_modules/') && !p.startsWith('node_modules/') && !p.startsWith('.git/'));

  const firstSegments = new Set(rawPaths.map((p) => p.split('/')[0]));
  const stripRootPrefix =
    firstSegments.size === 1 && rawPaths.every((p) => p.includes('/'))
      ? `${Array.from(firstSegments)[0]}/`
      : '';

  const files: WebsiteFile[] = [];
  const assets: WebsiteAsset[] = [];

  for (const entry of entries) {
    let relPath = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (relPath.startsWith('__MACOSX/') || relPath.includes('node_modules/') || relPath.startsWith('.git/')) {
      continue;
    }
    if (stripRootPrefix && relPath.startsWith(stripRootPrefix)) {
      relPath = relPath.slice(stripRootPrefix.length);
    }
    const safePath = sanitizeProjectPath(relPath);
    if (!safePath) continue;

    const ext = safePath.split('.').pop()?.toLowerCase() || '';
    if (TEXT_EXTENSIONS.has(ext)) {
      const content = await entry.async('string');
      files.push({
        path: safePath,
        language: inferLanguageFromPath(safePath),
        content,
      });
    } else if (IMAGE_MIME_MAP[ext] && assets.length < 15) {
      const base64 = await entry.async('base64');
      const mimeType = IMAGE_MIME_MAP[ext];
      const normalizedAssetPath = safePath.startsWith('public/') ? safePath.slice(7) : safePath;
      const dataUrl = `data:${mimeType};base64,${base64}`;
      if (dataUrl.length < 360 * 1024) {
        assets.push({
          id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: safePath.split('/').pop() || 'asset',
          path: normalizedAssetPath,
          mimeType,
          size: Math.round((base64.length * 3) / 4),
          dataUrl,
        });
      }
    }
  }

  if (files.length === 0) {
    throw new Error('The ZIP archive does not contain any supported web source files (.html, .css, .js, .jsx, .tsx).');
  }

  const isReact =
    files.some((f) => f.path.endsWith('.jsx') || f.path.endsWith('.tsx')) ||
    files.some((f) => f.path === 'package.json' && f.content.includes('"react"'));

  const baseName = file.name.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ').trim() || 'Imported Project';
  const now = new Date().toISOString();

  return {
    id: `wbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    ownerUid,
    name: baseName.slice(0, 80),
    description: `Imported from ${file.name} (${files.length} files)`,
    framework: isReact ? 'react' : 'html',
    files,
    assets,
    createdAt: now,
    updatedAt: now,
  };
}
