import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FolderPlus,
  Globe,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Check,
  X,
  Lock,
} from 'lucide-react';
import type {
  WebsiteAsset,
  WebsiteBuilderProject,
  WebsiteFramework,
} from '../../services/websiteBuilderStorage';

interface WebsiteBuilderDashboardProps {
  projects: WebsiteBuilderProject[];
  isLoading: boolean;
  isGuestUser: boolean;
  onRequestAuth: (mode?: 'signin' | 'signup') => void;
  onGenerateWebsite: (params: {
    prompt: string;
    framework: WebsiteFramework;
    assets: WebsiteAsset[];
  }) => Promise<void>;
  onCreateBlank: (framework: WebsiteFramework) => Promise<void>;
  onImportZip: (file: File) => Promise<void>;
  onOpenProject: (project: WebsiteBuilderProject) => void;
  onRenameProject: (projectId: string, newName: string) => Promise<void>;
  onDuplicateProject: (project: WebsiteBuilderProject) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onExportProject: (project: WebsiteBuilderProject) => Promise<void>;
}

const PROMPT_STARTERS = [
  {
    label: 'SaaS Product Landing',
    prompt:
      'Build a modern dark-mode SaaS landing page for an analytics platform with interactive pricing toggle, feature comparison tabs, animated hero cards, and working demo request form.',
  },
  {
    label: 'Creative Portfolio',
    prompt:
      'Build a responsive designer and developer portfolio website with filterable project showcase grid, interactive project detail modal, testimonials, and validated contact form.',
  },
  {
    label: 'Restaurant & Booking',
    prompt:
      'Build an upscale artisan bistro website with categorized interactive menu filters, photo showcase section, chef story, and working table reservation form.',
  },
  {
    label: 'Course Academy',
    prompt:
      'Build an online learning academy website with multi-section curriculum explorer, student login & registration modal, instructor cards, and FAQ accordion.',
  },
];

export const WebsiteBuilderDashboard: React.FC<WebsiteBuilderDashboardProps> = ({
  projects,
  isLoading,
  isGuestUser,
  onRequestAuth,
  onGenerateWebsite,
  onCreateBlank,
  onImportZip,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onExportProject,
}) => {
  const [prompt, setPrompt] = useState('');
  const [framework, setFramework] = useState<WebsiteFramework>('react');
  const [pendingAssets, setPendingAssets] = useState<WebsiteAsset[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'react' | 'html' | 'published'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const zipInputRef = useRef<HTMLInputElement>(null);
  const assetInputRef = useRef<HTMLInputElement>(null);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterType === 'react' && p.framework !== 'react') return false;
      if (filterType === 'html' && p.framework !== 'html') return false;
      if (filterType === 'published' && !p.publishedUrl) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.framework.toLowerCase().includes(q)
      );
    });
  }, [projects, searchQuery, filterType]);

  const handleAttachAssets = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setGenError(null);
    const next: WebsiteAsset[] = [...pendingAssets];

    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) {
        setGenError(`Skipped "${file.name}": only image assets (PNG, JPG, WebP, SVG) are supported.`);
        continue;
      }
      if (file.size > 340 * 1024) {
        setGenError(`Image "${file.name}" exceeds 340 KB limit for cloud persistence.`);
        continue;
      }
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed reading image file.'));
        reader.readAsDataURL(file);
      });
      next.push({
        id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        path: `assets/${cleanName}`,
        mimeType: file.type,
        size: file.size,
        dataUrl,
      });
    }
    setPendingAssets(next.slice(0, 8));
  };

  const handleSubmitGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || prompt.trim().length < 4) {
      setGenError('Describe the website you want to build (at least 4 characters).');
      return;
    }
    setGenError(null);
    setIsGenerating(true);
    try {
      await onGenerateWebsite({
        prompt: prompt.trim(),
        framework,
        assets: pendingAssets,
      });
      setPrompt('');
      setPendingAssets([]);
    } catch (err: any) {
      setGenError(err?.message || 'Website generation failed. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleZipSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await onImportZip(file);
    } catch (err: any) {
      setGenError(err?.message || 'Failed to import ZIP archive.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#070b14] text-slate-100 p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {isGuestUser && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-amber-100">
                <span className="font-semibold">Local Sandbox Mode:</span> Projects are stored privately in this browser. Sign in with your ISHAI or Google account to sync projects across devices and publish live to Vercel.
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRequestAuth('signin')}
              className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In to Sync &amp; Publish
            </button>
          </div>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-sky-400" />
                <span>Create a Website from a Prompt</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Describe any landing page, multi-page site, or interactive web app. Website Builder X writes clean, editable React or HTML/CSS/JS source code ready to preview and deploy.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFramework('react')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  framework === 'react'
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                React + Vite
              </button>
              <button
                type="button"
                onClick={() => setFramework('html')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  framework === 'html'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                HTML / CSS / JS
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmitGenerate} className="space-y-3">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              disabled={isGenerating}
              placeholder="Example: Build a modern photography studio website with a dark gallery grid, pricing packages, booking inquiry form, and responsive navigation bar..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none resize-y"
            />

            {pendingAssets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    <img
                      src={asset.dataUrl}
                      alt={asset.name}
                      className="w-6 h-6 rounded object-cover"
                    />
                    <span className="text-slate-200 max-w-[140px] truncate">{asset.path}</span>
                    <button
                      type="button"
                      onClick={() => setPendingAssets((prev) => prev.filter((a) => a.id !== asset.id))}
                      className="text-slate-400 hover:text-rose-400 cursor-pointer"
                      aria-label={`Remove ${asset.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {genError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                {genError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={assetInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleAttachAssets(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => assetInputRef.current?.click()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-950 hover:border-slate-500 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
                  <span>Attach Images</span>
                </button>

                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={handleZipSelect}
                />
                <button
                  type="button"
                  onClick={() => zipInputRef.current?.click()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-950 hover:border-slate-500 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Import ZIP</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onCreateBlank(framework)}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-950 hover:border-slate-500 text-xs font-medium text-slate-200 whitespace-nowrap cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-violet-400" />
                  <span>Blank {framework === 'react' ? 'React' : 'HTML'} Starter</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={isGenerating}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Building Website...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Website</span>
                  </>
                )}
              </button>
            </div>
          </form>

          <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Try starter prompts:</span>
            {PROMPT_STARTERS.map((s) => (
              <button
                key={s.label}
                type="button"
                disabled={isGenerating}
                onClick={() => setPrompt(s.prompt)}
                className="px-2.5 py-1 rounded-md border border-slate-800 bg-slate-950 hover:border-sky-500/60 hover:text-sky-300 text-[11px] text-slate-300 transition-colors cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-white">Your Website Projects</h3>
              <span className="text-xs text-slate-400 tabular-nums">
                {projects.length} {projects.length === 1 ? 'project' : 'projects'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search projects..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none w-48 sm:w-56"
                />
              </div>
              {(['all', 'react', 'html', 'published'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterType(f)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border capitalize whitespace-nowrap cursor-pointer ${
                    filterType === f
                      ? 'bg-slate-800 border-sky-500/60 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>Loading your workspace projects...</span>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/35 p-10 text-center space-y-3">
              <Globe className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-300">
                {projects.length === 0
                  ? 'No website projects yet'
                  : 'No projects match your current filter'}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Enter a prompt above to generate a complete website, import an existing ZIP archive, or start from a blank template.
              </p>
              {projects.length === 0 && (
                <button
                  type="button"
                  onClick={() => void onCreateBlank('react')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Blank React Website</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredProjects.map((project) => {
                const isEditing = editingId === project.id;
                const isDeleting = confirmDeleteId === project.id;

                return (
                  <div
                    key={project.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/75 hover:border-slate-700 p-4 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 flex-1">
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && editingName.trim()) {
                                  void onRenameProject(project.id, editingName.trim());
                                  setEditingId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingId(null);
                                }
                              }}
                              className="w-full rounded-md border border-sky-500 bg-slate-950 px-2 py-1 text-sm text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (editingName.trim()) {
                                  void onRenameProject(project.id, editingName.trim());
                                }
                                setEditingId(null);
                              }}
                              className="p-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                              title="Save name"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenProject(project)}
                            className="text-left text-sm font-bold text-white hover:text-sky-400 transition-colors truncate cursor-pointer"
                          >
                            {project.name}
                          </button>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5 tabular-nums">
                        <span className="font-semibold text-sky-400 uppercase">
                          {project.framework === 'react' ? 'React' : 'HTML/JS'}
                        </span>
                        <span>·</span>
                        <span>{project.files.length} files</span>
                        <span>·</span>
                        <span>{new Date(project.updatedAt).toLocaleDateString()}</span>
                      </div>

                      <p className="text-xs text-slate-400 line-clamp-2 min-h-[32px]">
                        {project.description || 'Custom web application'}
                      </p>

                      {project.publishedUrl && (
                        <a
                          href={project.publishedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 truncate max-w-full"
                        >
                          <Globe className="w-3 h-3 shrink-0" />
                          <span className="truncate">{project.publishedUrl.replace(/^https?:\/\//, '')}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                        <span>Open Studio</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(project.id);
                            setEditingName(project.name);
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                          title="Rename project"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDuplicateProject(project)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                          title="Duplicate project"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onExportProject(project)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                          title="Download ZIP"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {isDeleting ? (
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteProject(project.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(project.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer"
                            title="Delete project"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
