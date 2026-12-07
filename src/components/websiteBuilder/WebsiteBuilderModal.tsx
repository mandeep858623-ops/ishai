import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Code2,
  Columns,
  Copy,
  Download,
  Eye,
  FileCode2,
  FolderOpen,
  History,
  ImagePlus,
  Laptop,
  Layers,
  Loader2,
  Monitor,
  Plus,
  Redo2,
  RefreshCw,
  Rocket,
  Save,
  Settings,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  Trash2,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import {
  createStarterProject,
  deleteWebsiteProject,
  exportProjectAsZip,
  importProjectFromZip,
  inferLanguageFromPath,
  loadProjectVersions,
  loadUserWebsiteProjects,
  sanitizeProjectPath,
  saveWebsiteProject,
  type WebsiteAsset,
  type WebsiteBuilderProject,
  type WebsiteBuilderVersion,
  type WebsiteFile,
  type WebsiteFramework,
} from '../../services/websiteBuilderStorage';
import { buildWebsitePreview } from '../../services/websiteBuilderPreview';
import { WebsiteBuilderDashboard } from './WebsiteBuilderDashboard';
import { WebsiteBuilderPublishModal } from './WebsiteBuilderPublishModal';

export interface WebsiteBuilderModalProps {
  onClose: () => void;
  currentUser: {
    uid: string;
    fullName: string;
    email: string;
    role: 'user' | 'guest' | 'superai';
  } | null;
  authToken?: string | null;
  onRequestAuth: (mode?: 'signin' | 'signup') => void;
  onLog?: (
    msg: string,
    level?: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' | 'INTELLIGENCE' | 'AI' | 'USER'
  ) => void;
}

interface ConsoleEntry {
  id: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  time: string;
}

const QUICK_AI_EDITS = [
  { label: 'Make More Modern', prompt: 'Upgrade typography, visual hierarchy, spacing, subtle hover transitions, and card styling to feel ultra-modern while preserving all features.' },
  { label: 'Add Login & Signup', prompt: 'Add a working interactive Login and Registration modal/page with email validation, password visibility toggle, and user session state.' },
  { label: 'Animated Navbar', prompt: 'Upgrade the navigation bar with smooth sticky backdrop blur, animated active link indicator, and responsive mobile drawer menu.' },
  { label: 'Change Color Theme', prompt: 'Refresh the entire website color palette to a refined warm amber & deep charcoal aesthetic with accessible text contrast.' },
  { label: 'Add Contact Form', prompt: 'Add a working interactive Contact section with validated name, email, subject, message fields and instant submission confirmation.' },
  { label: 'Fix Code Errors', prompt: 'Inspect all files and fix any syntax errors, broken imports, missing handlers, or runtime issues.' },
];

export const WebsiteBuilderModal: React.FC<WebsiteBuilderModalProps> = ({
  onClose,
  currentUser,
  authToken,
  onRequestAuth,
  onLog,
}) => {
  const ownerUid = currentUser?.uid || 'guest_local';
  const isGuestUser = !currentUser || currentUser.role === 'guest';

  const [projects, setProjects] = useState<WebsiteBuilderProject[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [activeProject, setActiveProject] = useState<WebsiteBuilderProject | null>(null);

  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string>('');
  const [sidebarTab, setSidebarTab] = useState<'ai' | 'files' | 'versions' | 'assets' | 'settings'>('ai');
  const [paneMode, setPaneMode] = useState<'split' | 'code' | 'preview'>('split');
  const [deviceMode, setDeviceMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [requestedPage, setRequestedPage] = useState<string>('index.html');
  const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);

  const [undoStack, setUndoStack] = useState<WebsiteFile[][]>([]);
  const [redoStack, setRedoStack] = useState<WebsiteFile[][]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const lastManualSnapshotRef = useRef<number>(0);

  const [aiInstruction, setAiInstruction] = useState('');
  const [isAiEditing, setIsAiEditing] = useState(false);
  const [lastAiReport, setLastAiReport] = useState<{
    summary: string;
    editedPaths: string[];
  } | null>(null);

  const [versions, setVersions] = useState<WebsiteBuilderVersion[]>([]);
  const [backupLabel, setBackupLabel] = useState('');
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);

  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedAssetPath, setCopiedAssetPath] = useState<string | null>(null);

  const [publishOpen, setPublishOpen] = useState(false);

  const assetUploadRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, type });
    window.setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const refreshProjects = useCallback(async () => {
    setProjectsLoading(true);
    try {
      const list = await loadUserWebsiteProjects(ownerUid);
      setProjects(list);
    } catch (err: any) {
      showToast(err?.message || 'Failed loading projects', 'err');
    } finally {
      setProjectsLoading(false);
    }
  }, [ownerUid, showToast]);

  useEffect(() => {
    setActiveProject(null);
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== 'wbx-preview') return;

      if (data.type === 'navigate' && typeof data.page === 'string') {
        setRequestedPage(data.page);
      } else if (data.type === 'console') {
        const entry: ConsoleEntry = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          level: data.level === 'error' ? 'error' : data.level === 'warn' ? 'warn' : 'log',
          message: String(data.message || ''),
          time: new Date().toLocaleTimeString(),
        };
        setConsoleLogs((prev) => [...prev.slice(-79), entry]);
        if (entry.level === 'error') {
          setConsoleOpen(true);
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  const openProjectInStudio = useCallback((project: WebsiteBuilderProject) => {
    setActiveProject(project);
    const defaultFile =
      project.files.find((f) => f.path === 'src/App.tsx') ||
      project.files.find((f) => f.path === 'src/App.jsx') ||
      project.files.find((f) => f.path === 'index.html') ||
      project.files[0];
    const initialPath = defaultFile?.path || '';
    setSelectedFilePath(initialPath);
    setOpenTabs(initialPath ? [initialPath] : []);
    setUndoStack([]);
    setRedoStack([]);
    setIsDirty(false);
    setLastAiReport(null);
    setConsoleLogs([]);
    setRequestedPage('index.html');
    void loadProjectVersions(project.ownerUid, project.id).then(setVersions);
  }, []);

  const handleGenerateWebsite = async (params: {
    prompt: string;
    framework: WebsiteFramework;
    assets: WebsiteAsset[];
  }) => {
    const res = await fetch('/api/website-builder/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: params.prompt,
        frameworkPreference: params.framework,
        assets: params.assets.map((a) => ({
          name: a.name,
          path: a.path,
          mimeType: a.mimeType,
        })),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to generate website.');
    }

    const now = new Date().toISOString();
    const project: WebsiteBuilderProject = {
      id: `wbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ownerUid,
      name: data.name || 'Generated Website',
      description: data.description || params.prompt.slice(0, 140),
      framework: data.framework === 'html' ? 'html' : 'react',
      files: data.files,
      assets: params.assets,
      createdAt: now,
      updatedAt: now,
    };

    const saved = await saveWebsiteProject(project, {
      saveVersionLabel: 'Initial AI Generation',
      prompt: params.prompt,
    });
    setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
    openProjectInStudio(saved);
    setLastAiReport({
      summary: data.summary || 'Website generated.',
      editedPaths: saved.files.map((f) => f.path),
    });
    onLog?.(`Website Builder X created "${saved.name}" (${saved.files.length} files).`, 'SUCCESS');
  };

  const handleCreateBlank = async (framework: WebsiteFramework) => {
    const count = projects.length + 1;
    const project = createStarterProject(
      ownerUid,
      framework,
      `Website Project ${count}`
    );
    const saved = await saveWebsiteProject(project, {
      saveVersionLabel: 'Starter Template',
    });
    setProjects((prev) => [saved, ...prev]);
    openProjectInStudio(saved);
  };

  const handleImportZip = async (file: File) => {
    const imported = await importProjectFromZip(file, ownerUid);
    const saved = await saveWebsiteProject(imported, {
      saveVersionLabel: `Imported ${file.name}`,
    });
    setProjects((prev) => [saved, ...prev]);
    openProjectInStudio(saved);
    showToast(`Imported ${saved.files.length} files from ${file.name}`);
  };

  const handleRenameProject = async (projectId: string, newName: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    const updated = await saveWebsiteProject({ ...target, name: newName });
    setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)));
    if (activeProject?.id === projectId) {
      setActiveProject(updated);
    }
  };

  const handleDuplicateProject = async (project: WebsiteBuilderProject) => {
    const now = new Date().toISOString();
    const copy: WebsiteBuilderProject = {
      ...project,
      id: `wbx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: `${project.name} Copy`,
      vercelProjectId: undefined,
      vercelProjectName: undefined,
      publishedUrl: undefined,
      lastDeploymentId: undefined,
      lastDeploymentStatus: undefined,
      createdAt: now,
      updatedAt: now,
    };
    const saved = await saveWebsiteProject(copy, { saveVersionLabel: `Duplicated from ${project.name}` });
    setProjects((prev) => [saved, ...prev]);
    showToast(`Duplicated "${project.name}"`);
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteWebsiteProject(ownerUid, projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProject?.id === projectId) {
      setActiveProject(null);
    }
    showToast('Project deleted');
  };

  const pushUndoSnapshot = useCallback((filesSnapshot: WebsiteFile[]) => {
    setUndoStack((prev) => [...prev.slice(-24), filesSnapshot.map((f) => ({ ...f }))]);
    setRedoStack([]);
  }, []);

  const handleUndo = () => {
    if (!activeProject || undoStack.length === 0) return;
    const previousFiles = undoStack[undoStack.length - 1];
    setRedoStack((prev) => [...prev, activeProject.files.map((f) => ({ ...f }))]);
    setUndoStack((prev) => prev.slice(0, -1));
    setActiveProject({ ...activeProject, files: previousFiles });
    setIsDirty(true);
  };

  const handleRedo = () => {
    if (!activeProject || redoStack.length === 0) return;
    const nextFiles = redoStack[redoStack.length - 1];
    setUndoStack((prev) => [...prev, activeProject.files.map((f) => ({ ...f }))]);
    setRedoStack((prev) => prev.slice(0, -1));
    setActiveProject({ ...activeProject, files: nextFiles });
    setIsDirty(true);
  };

  const handleFileContentChange = (nextContent: string) => {
    if (!activeProject || !selectedFilePath) return;
    const now = Date.now();
    if (now - lastManualSnapshotRef.current > 1400) {
      pushUndoSnapshot(activeProject.files);
      lastManualSnapshotRef.current = now;
    }
    setActiveProject({
      ...activeProject,
      files: activeProject.files.map((f) =>
        f.path === selectedFilePath ? { ...f, content: nextContent } : f
      ),
    });
    setIsDirty(true);
  };

  const handleSaveProject = async (saveLabel?: string) => {
    if (!activeProject) return;
    setIsSaving(true);
    try {
      const saved = await saveWebsiteProject(
        activeProject,
        saveLabel ? { saveVersionLabel: saveLabel } : undefined
      );
      setActiveProject(saved);
      setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setIsDirty(false);
      if (saveLabel) {
        const nextVersions = await loadProjectVersions(saved.ownerUid, saved.id);
        setVersions(nextVersions);
      }
      showToast('Project saved');
    } catch (err: any) {
      showToast(err?.message || 'Failed saving project', 'err');
    } finally {
      setIsSaving(false);
    }
  };

  const previewResult = useMemo(() => {
    if (!activeProject) {
      return {
        srcDoc: '',
        activePage: 'index.html',
        availablePages: ['index.html'],
        compileErrors: [],
      };
    }
    return buildWebsitePreview({
      framework: activeProject.framework,
      files: activeProject.files,
      assets: activeProject.assets,
      requestedPage,
    });
  }, [activeProject, requestedPage, previewRefreshNonce]);

  const handleAiEdit = async (customInstruction?: string) => {
    if (!activeProject) return;
    const text = (customInstruction ?? aiInstruction).trim();
    if (!text) {
      showToast('Enter an editing instruction first', 'err');
      return;
    }

    setIsAiEditing(true);
    try {
      const errorList = [
        ...previewResult.compileErrors.map((e) => `${e.path}: ${e.message}`),
        ...consoleLogs.filter((l) => l.level === 'error').map((l) => l.message),
      ].slice(0, 12);

      const res = await fetch('/api/website-builder/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: text,
          framework: activeProject.framework,
          files: activeProject.files,
          assets: activeProject.assets.map((a) => ({
            name: a.name,
            path: a.path,
            mimeType: a.mimeType,
          })),
          runtimeErrors: errorList,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'AI edit failed.');
      }

      pushUndoSnapshot(activeProject.files);
      const updatedProject: WebsiteBuilderProject = {
        ...activeProject,
        files: data.files,
      };
      const saved = await saveWebsiteProject(updatedProject, {
        saveVersionLabel: `AI: ${text.slice(0, 48)}`,
        prompt: text,
      });

      setActiveProject(saved);
      setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setIsDirty(false);
      setConsoleLogs([]);
      setLastAiReport({
        summary: data.summary,
        editedPaths: data.editedPaths || [],
      });
      if (!customInstruction) setAiInstruction('');

      const focusPath = data.editedPaths?.[0];
      if (focusPath && saved.files.some((f) => f.path === focusPath)) {
        setSelectedFilePath(focusPath);
        setOpenTabs((prev) => (prev.includes(focusPath) ? prev : [...prev, focusPath]));
      }

      const nextVersions = await loadProjectVersions(saved.ownerUid, saved.id);
      setVersions(nextVersions);
      showToast(`AI updated ${data.editedPaths?.length || 1} file(s)`);
    } catch (err: any) {
      showToast(err?.message || 'AI edit failed', 'err');
    } finally {
      setIsAiEditing(false);
    }
  };

  const handleSelectFile = (filePath: string) => {
    setSelectedFilePath(filePath);
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
  };

  const handleCloseTab = (filePath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextTabs = openTabs.filter((t) => t !== filePath);
    setOpenTabs(nextTabs);
    if (selectedFilePath === filePath) {
      setSelectedFilePath(nextTabs[nextTabs.length - 1] || '');
    }
  };

  const handleCreateNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    const safe = sanitizeProjectPath(newFilePath);
    if (!safe) {
      showToast('Invalid file path (e.g. src/components/Hero.jsx or pricing.html)', 'err');
      return;
    }
    if (activeProject.files.some((f) => f.path === safe)) {
      showToast('A file already exists at that path', 'err');
      return;
    }
    pushUndoSnapshot(activeProject.files);
    const created: WebsiteFile = {
      path: safe,
      language: inferLanguageFromPath(safe),
      content: '',
    };
    setActiveProject({
      ...activeProject,
      files: [...activeProject.files, created],
    });
    setOpenTabs((prev) => [...prev, safe]);
    setSelectedFilePath(safe);
    setNewFilePath('');
    setNewFileOpen(false);
    setIsDirty(true);
  };

  const handleDeleteFile = (filePath: string) => {
    if (!activeProject || filePath === 'index.html') return;
    pushUndoSnapshot(activeProject.files);
    const nextFiles = activeProject.files.filter((f) => f.path !== filePath);
    setActiveProject({ ...activeProject, files: nextFiles });
    const nextTabs = openTabs.filter((t) => t !== filePath);
    setOpenTabs(nextTabs);
    if (selectedFilePath === filePath) {
      setSelectedFilePath(nextTabs[0] || nextFiles[0]?.path || '');
    }
    setIsDirty(true);
  };

  const handleUploadProjectAsset = async (fileList: FileList | null) => {
    if (!activeProject || !fileList || fileList.length === 0) return;
    const nextAssets = [...activeProject.assets];
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) {
        showToast(`"${file.name}" skipped — only image assets supported`, 'err');
        continue;
      }
      if (file.size > 340 * 1024) {
        showToast(`"${file.name}" exceeds 340 KB cloud sync limit`, 'err');
        continue;
      }
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed reading file'));
        reader.readAsDataURL(file);
      });
      const path = `assets/${cleanName}`;
      const existingIdx = nextAssets.findIndex((a) => a.path === path);
      const assetObj: WebsiteAsset = {
        id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        path,
        mimeType: file.type,
        size: file.size,
        dataUrl,
      };
      if (existingIdx >= 0) nextAssets[existingIdx] = assetObj;
      else nextAssets.push(assetObj);
    }
    setActiveProject({ ...activeProject, assets: nextAssets });
    setIsDirty(true);
    showToast('Asset added to project');
  };

  const handleRestoreVersion = async (ver: WebsiteBuilderVersion) => {
    if (!activeProject) return;
    pushUndoSnapshot(activeProject.files);
    const restored: WebsiteBuilderProject = {
      ...activeProject,
      files: ver.files.map((f) => ({ ...f })),
    };
    setActiveProject(restored);
    setSelectedFilePath(restored.files[0]?.path || '');
    setOpenTabs(restored.files[0]?.path ? [restored.files[0].path] : []);
    setIsDirty(true);
    showToast(`Restored backup: ${ver.label}`);
  };

  const activeFile = useMemo(() => {
    if (!activeProject || !selectedFilePath) return null;
    return activeProject.files.find((f) => f.path === selectedFilePath) || null;
  }, [activeProject, selectedFilePath]);

  const errorCount =
    previewResult.compileErrors.length + consoleLogs.filter((l) => l.level === 'error').length;

  const lineCount = activeFile ? activeFile.content.split('\n').length : 0;

  return (
    <div className="fixed inset-0 z-[110] bg-black/85 backdrop-blur-sm flex items-center justify-center p-1 sm:p-3">
      <div className="w-full h-full max-w-[1680px] rounded-xl sm:rounded-2xl border border-slate-800 bg-[#080d17] text-slate-100 shadow-2xl flex flex-col overflow-hidden">
        <header className="h-14 px-3 sm:px-4 border-b border-slate-800 bg-slate-950/95 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeProject ? (
              <button
                type="button"
                onClick={() => setActiveProject(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Projects</span>
              </button>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-sky-600/20 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
                <Layers className="w-4 h-4" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-white truncate">
                  {activeProject ? activeProject.name : 'Website Builder X'}
                </h1>
                {activeProject && (
                  <span className="hidden md:inline text-[11px] text-slate-400 font-medium">
                    · {activeProject.framework === 'react' ? 'React + Vite' : 'HTML / CSS / JS'}
                  </span>
                )}
              </div>
              {!activeProject && (
                <p className="text-[11px] text-slate-400 hidden sm:block">
                  AI Website Creator, Split-Screen IDE &amp; Live Vercel Publishing
                </p>
              )}
            </div>
          </div>

          {activeProject ? (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="p-1.5 sm:px-2 sm:py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 disabled:opacity-35 text-xs text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                title="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="p-1.5 sm:px-2 sm:py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 disabled:opacity-35 text-xs text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                title="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => void handleSaveProject()}
                disabled={isSaving}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  isDirty
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-slate-800 bg-slate-900 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{isDirty ? 'Save*' : 'Saved'}</span>
              </button>

              <button
                type="button"
                onClick={() => void exportProjectAsZip(activeProject)}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                title="Download project ZIP"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ZIP</span>
              </button>

              <div className="hidden lg:flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDeviceMode('desktop')}
                  className={`p-1.5 rounded-md cursor-pointer ${deviceMode === 'desktop' ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:text-white'}`}
                  title="Desktop preview"
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceMode('tablet')}
                  className={`p-1.5 rounded-md cursor-pointer ${deviceMode === 'tablet' ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:text-white'}`}
                  title="Tablet preview (768px)"
                >
                  <Tablet className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceMode('mobile')}
                  className={`p-1.5 rounded-md cursor-pointer ${deviceMode === 'mobile' ? 'bg-slate-800 text-sky-400' : 'text-slate-400 hover:text-white'}`}
                  title="Mobile preview (390px)"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPaneMode('code')}
                  className={`px-2 py-1 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer ${paneMode === 'code' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaneMode('split')}
                  className={`hidden md:flex px-2 py-1 rounded-md text-xs font-medium items-center gap-1 whitespace-nowrap cursor-pointer ${paneMode === 'split' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaneMode('preview')}
                  className={`px-2 py-1 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer ${paneMode === 'preview' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Preview</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isDirty) void handleSaveProject();
                  setPublishOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Publish</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 shrink-0 cursor-pointer"
                aria-label="Close Website Builder X"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              {currentUser && currentUser.role !== 'guest' ? (
                <span className="hidden sm:inline text-xs text-slate-400">
                  Signed in as <strong className="text-slate-200">{currentUser.fullName}</strong>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onRequestAuth('signin')}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Sign In
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                aria-label="Close Website Builder X"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </header>

        {toastMsg && (
          <div
            className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b shrink-0 ${
              toastMsg.type === 'err'
                ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                : 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
            }`}
          >
            <span>{toastMsg.text}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!activeProject ? (
          <WebsiteBuilderDashboard
            projects={projects}
            isLoading={projectsLoading}
            isGuestUser={isGuestUser}
            onRequestAuth={onRequestAuth}
            onGenerateWebsite={handleGenerateWebsite}
            onCreateBlank={handleCreateBlank}
            onImportZip={handleImportZip}
            onOpenProject={openProjectInStudio}
            onRenameProject={handleRenameProject}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onExportProject={exportProjectAsZip}
          />
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/80 flex flex-col max-h-[38vh] lg:max-h-none shrink-0">
              <div className="grid grid-cols-5 border-b border-slate-800 text-[11px] font-semibold">
                {(
                  [
                    { id: 'ai', label: 'AI', icon: Sparkles },
                    { id: 'files', label: 'Files', icon: FolderOpen },
                    { id: 'versions', label: 'History', icon: History },
                    { id: 'assets', label: 'Assets', icon: ImagePlus },
                    { id: 'settings', label: 'Config', icon: Settings },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSidebarTab(t.id)}
                      className={`py-2.5 flex flex-col items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                        sidebarTab === t.id
                          ? 'border-sky-400 text-sky-400 bg-slate-900/60'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
                {sidebarTab === 'ai' && (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-200">
                      AI Website Editor
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Instruct AI to edit specific components, pages, colors, or fix runtime bugs without wiping your project.
                    </p>
                    <textarea
                      value={aiInstruction}
                      onChange={(e) => setAiInstruction(e.target.value)}
                      rows={4}
                      disabled={isAiEditing}
                      placeholder="Example: Add a responsive pricing comparison table with monthly/yearly toggle..."
                      className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none resize-y"
                    />
                    <button
                      type="button"
                      disabled={isAiEditing}
                      onClick={() => void handleAiEdit()}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      {isAiEditing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Applying AI Edits...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Apply AI Edit</span>
                        </>
                      )}
                    </button>

                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="text-[11px] font-semibold text-slate-400">
                        Quick Actions
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_AI_EDITS.map((q) => (
                          <button
                            key={q.label}
                            type="button"
                            disabled={isAiEditing}
                            onClick={() => void handleAiEdit(q.prompt)}
                            className="px-2.5 py-1 rounded-md border border-slate-800 bg-slate-900 hover:border-sky-500/60 hover:text-sky-300 text-[11px] text-slate-300 cursor-pointer"
                          >
                            {q.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {lastAiReport && (
                      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-1.5 text-xs">
                        <div className="font-semibold text-emerald-400">Last AI Update</div>
                        <p className="text-slate-300 text-[11px] leading-relaxed">
                          {lastAiReport.summary}
                        </p>
                        {lastAiReport.editedPaths.length > 0 && (
                          <div className="text-[11px] text-slate-400">
                            Updated: {lastAiReport.editedPaths.join(', ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {sidebarTab === 'files' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200 tabular-nums">
                        Project Files ({activeProject.files.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewFileOpen((v) => !v)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 border border-slate-700 hover:border-sky-500 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>New File</span>
                      </button>
                    </div>

                    {newFileOpen && (
                      <form onSubmit={handleCreateNewFile} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newFilePath}
                          onChange={(e) => setNewFilePath(e.target.value)}
                          placeholder="src/components/Hero.jsx"
                          autoFocus
                          className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          Add
                        </button>
                      </form>
                    )}

                    <div className="space-y-1">
                      {activeProject.files
                        .slice()
                        .sort((a, b) => a.path.localeCompare(b.path))
                        .map((f) => {
                          const isSelected = f.path === selectedFilePath;
                          return (
                            <div
                              key={f.path}
                              className={`group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                                isSelected
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                                  : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                              }`}
                              onClick={() => handleSelectFile(f.path)}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                                <span className="truncate font-mono text-[11px]">{f.path}</span>
                              </div>
                              {f.path !== 'index.html' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteFile(f.path);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                                  title="Delete file"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {sidebarTab === 'versions' && (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-200">
                      Version History &amp; Backups
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={backupLabel}
                        onChange={(e) => setBackupLabel(e.target.value)}
                        placeholder="Checkpoint name..."
                        className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const label = backupLabel.trim() || `Manual Backup ${new Date().toLocaleTimeString()}`;
                          void handleSaveProject(label);
                          setBackupLabel('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                      >
                        Snapshot
                      </button>
                    </div>

                    {versions.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Backups are saved automatically after AI edits or manual snapshots.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {versions.map((v) => (
                          <div
                            key={v.id}
                            className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 space-y-1.5"
                          >
                            <div className="text-xs font-semibold text-slate-200 truncate">
                              {v.label}
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                              <span>{new Date(v.createdAt).toLocaleString()}</span>
                              <button
                                type="button"
                                onClick={() => void handleRestoreVersion(v)}
                                className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
                              >
                                Restore
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {sidebarTab === 'assets' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        Images &amp; Assets
                      </span>
                      <input
                        ref={assetUploadRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadProjectAsset(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => assetUploadRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <ImagePlus className="w-3 h-3" />
                        <span>Upload</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Reference uploaded files by path (e.g. <code className="text-slate-200">assets/photo.png</code>) in your HTML, CSS, or JSX.
                    </p>
                    {activeProject.assets.length === 0 ? (
                      <p className="text-xs text-slate-500">No images uploaded yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {activeProject.assets.map((asset) => (
                          <div
                            key={asset.id}
                            className="rounded-lg border border-slate-800 bg-slate-900/60 p-2 flex items-center gap-2.5"
                          >
                            <img
                              src={asset.dataUrl}
                              alt={asset.name}
                              className="w-10 h-10 rounded object-cover shrink-0 bg-slate-950"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-mono text-slate-200 truncate">
                                {asset.path}
                              </div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {Math.round(asset.size / 1024)} KB
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(asset.path);
                                setCopiedAssetPath(asset.path);
                                window.setTimeout(() => setCopiedAssetPath(null), 1500);
                              }}
                              className="p-1.5 text-slate-400 hover:text-sky-400 cursor-pointer"
                              title="Copy asset path"
                            >
                              {copiedAssetPath === asset.path ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveProject({
                                  ...activeProject,
                                  assets: activeProject.assets.filter((a) => a.id !== asset.id),
                                });
                                setIsDirty(true);
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                              title="Remove asset"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {sidebarTab === 'settings' && (
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <label className="text-slate-400 font-medium">Project Name</label>
                      <input
                        type="text"
                        value={activeProject.name}
                        onChange={(e) => {
                          setActiveProject({ ...activeProject, name: e.target.value });
                          setIsDirty(true);
                        }}
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-slate-400 font-medium">Description</label>
                      <textarea
                        rows={3}
                        value={activeProject.description}
                        onChange={(e) => {
                          setActiveProject({ ...activeProject, description: e.target.value });
                          setIsDirty(true);
                        }}
                        className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    {activeProject.publishedUrl && (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 space-y-1">
                        <div className="font-semibold text-emerald-300">Live Vercel URL</div>
                        <a
                          href={activeProject.publishedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate text-white hover:underline"
                        >
                          {activeProject.publishedUrl}
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>

            <div className="flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {paneMode !== 'preview' && (
                <section
                  className={`flex flex-col min-w-0 min-h-0 bg-[#0b101b] ${
                    paneMode === 'split'
                      ? 'flex-1 border-b lg:border-b-0 lg:border-r border-slate-800'
                      : 'flex-1'
                  }`}
                >
                  <div className="h-10 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between px-2 gap-2 shrink-0">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {openTabs.map((tabPath) => {
                        const active = tabPath === selectedFilePath;
                        return (
                          <div
                            key={tabPath}
                            onClick={() => setSelectedFilePath(tabPath)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer whitespace-nowrap shrink-0 ${
                              active
                                ? 'bg-slate-800 text-sky-300 border border-slate-700'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                            }`}
                          >
                            <span>{tabPath}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCloseTab(tabPath, e)}
                              className="text-slate-500 hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {activeFile && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(activeFile.content);
                          setCopiedCode(true);
                          window.setTimeout(() => setCopiedCode(false), 1500);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-400 hover:text-white shrink-0 cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>

                  {activeFile ? (
                    <div className="flex-1 min-h-0 flex overflow-hidden relative">
                      <div
                        aria-hidden
                        className="w-12 py-3 pr-2 text-right font-mono text-[11px] leading-6 text-slate-600 select-none bg-slate-950/40 border-r border-slate-900 overflow-hidden tabular-nums shrink-0"
                      >
                        {Array.from({ length: Math.min(lineCount, 400) }, (_, idx) => (
                          <div key={idx}>{idx + 1}</div>
                        ))}
                      </div>
                      <textarea
                        value={activeFile.content}
                        onChange={(e) => handleFileContentChange(e.target.value)}
                        spellCheck={false}
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            const target = e.currentTarget;
                            const start = target.selectionStart;
                            const end = target.selectionEnd;
                            const nextVal =
                              activeFile.content.slice(0, start) +
                              '  ' +
                              activeFile.content.slice(end);
                            handleFileContentChange(nextVal);
                            requestAnimationFrame(() => {
                              target.selectionStart = target.selectionEnd = start + 2;
                            });
                          }
                        }}
                        className="flex-1 w-full h-full bg-transparent text-slate-100 font-mono text-xs leading-6 p-3 resize-none focus:outline-none overflow-auto"
                      />
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                      Select a file from the Files panel to inspect or edit source code.
                    </div>
                  )}
                </section>
              )}

              {paneMode !== 'code' && (
                <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#060a12]">
                  <div className="h-10 px-3 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Laptop className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      {activeProject.framework === 'html' && previewResult.availablePages.length > 1 ? (
                        <select
                          value={previewResult.activePage}
                          onChange={(e) => setRequestedPage(e.target.value)}
                          className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none"
                        >
                          {previewResult.availablePages.map((pg) => (
                            <option key={pg} value={pg}>
                              /{pg}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="px-2.5 py-1 rounded-md border border-slate-800 bg-slate-900/90 text-[11px] font-mono text-slate-400 truncate max-w-sm">
                          {activeProject.publishedUrl || `preview://ishai.local/${previewResult.activePage}`}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setConsoleLogs([]);
                          setPreviewRefreshNonce((n) => n + 1);
                        }}
                        className="p-1.5 rounded-md border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
                        title="Refresh preview"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConsoleOpen((o) => !o)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                          errorCount > 0
                            ? 'border-rose-500/50 bg-rose-950/40 text-rose-300'
                            : 'border-slate-800 bg-slate-900 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Terminal className="w-3 h-3" />
                        <span>Console</span>
                        {errorCount > 0 && <span className="tabular-nums font-bold">({errorCount})</span>}
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 overflow-auto p-2 sm:p-4 flex items-stretch justify-center bg-[#090e1a]">
                    <div
                      className={`h-full rounded-lg overflow-hidden border border-slate-800 bg-white shadow-xl transition-all duration-200 ${
                        deviceMode === 'desktop'
                          ? 'w-full'
                          : deviceMode === 'tablet'
                          ? 'w-[768px] max-w-full'
                          : 'w-[390px] max-w-full'
                      }`}
                    >
                      <iframe
                        key={`${activeProject.id}_${previewRefreshNonce}_${previewResult.activePage}`}
                        title="Website Builder X Live Preview"
                        srcDoc={previewResult.srcDoc}
                        sandbox="allow-scripts allow-forms allow-modals"
                        className="w-full h-full border-0 bg-white"
                      />
                    </div>
                  </div>

                  {consoleOpen && (
                    <div className="h-44 border-t border-slate-800 bg-slate-950 flex flex-col shrink-0">
                      <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 font-semibold text-slate-300">
                          <AlertCircle className={`w-3.5 h-3.5 ${errorCount > 0 ? 'text-rose-400' : 'text-slate-500'}`} />
                          <span>Preview Console &amp; Diagnostics</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {errorCount > 0 && (
                            <button
                              type="button"
                              disabled={isAiEditing}
                              onClick={() =>
                                void handleAiEdit(
                                  'Inspect the runtime/syntax errors reported in the preview console and fix every issue cleanly.'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500 hover:bg-rose-400 text-white font-semibold text-[11px] cursor-pointer"
                            >
                              <Wrench className="w-3 h-3" />
                              <span>Fix Errors with AI</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConsoleLogs([])}
                            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                          >
                            Clear
                          </button>
                          <button
                            type="button"
                            onClick={() => setConsoleOpen(false)}
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] space-y-1 tabular-nums">
                        {previewResult.compileErrors.map((err, i) => (
                          <div key={`ce_${i}`} className="text-rose-300">
                            [Build] {err.path}: {err.message}
                          </div>
                        ))}
                        {consoleLogs.length === 0 && previewResult.compileErrors.length === 0 ? (
                          <div className="text-slate-500">No console messages or runtime errors.</div>
                        ) : (
                          consoleLogs.map((entry) => (
                            <div
                              key={entry.id}
                              className={
                                entry.level === 'error'
                                  ? 'text-rose-300'
                                  : entry.level === 'warn'
                                  ? 'text-amber-300'
                                  : 'text-slate-300'
                              }
                            >
                              <span className="text-slate-600 mr-2">{entry.time}</span>
                              {entry.message}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        )}
      </div>

      {publishOpen && activeProject && (
        <WebsiteBuilderPublishModal
          project={activeProject}
          authToken={authToken}
          isGuestUser={isGuestUser}
          onRequestAuth={onRequestAuth}
          onProjectDeployed={async (updatedFields) => {
            const nextProj = { ...activeProject, ...updatedFields };
            const saved = await saveWebsiteProject(nextProj);
            setActiveProject(saved);
            setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
            if (updatedFields.publishedUrl) {
              onLog?.(`Website published live: ${updatedFields.publishedUrl}`, 'SUCCESS');
            }
          }}
          onClose={() => setPublishOpen(false)}
        />
      )}
    </div>
  );
};
