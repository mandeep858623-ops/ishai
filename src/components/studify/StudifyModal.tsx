import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GraduationCap,
  Home,
  BookOpen,
  FolderKanban,
  TrendingUp,
  Upload,
  User,
  Sun,
  Moon,
  X,
  Menu,
  Command,
  Zap,
  Search,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Info,
  Cloud,
  HardDrive,
} from 'lucide-react';
import {
  StudifyPaper,
  StudifyPredictorRun,
  StudifyProfile,
  StudifyProject,
  StudifyQuickCapture,
  StudifyQuickCaptureType,
  StudifyWorkspaceState,
  createDefaultStudifyProfile,
  loadPrivateStudifyState,
  savePrivateStudifyState,
} from '../../services/studifyStorage';
import { REFERENCE_PYQ_CATALOG } from '../../services/studifyCatalog';
import { StudifyDashboardView, StudifyTabId } from './StudifyDashboardView';
import { StudifyLibraryView } from './StudifyLibraryView';
import { StudifyWorkspaceView } from './StudifyWorkspaceView';
import { StudifyExamPredictorView } from './StudifyExamPredictorView';
import { StudifyUploadsView } from './StudifyUploadsView';
import { StudifyProfileView } from './StudifyProfileView';

interface StudifyModalProps {
  onClose: () => void;
  onLog?: (
    msg: string,
    level?: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR' | 'INTELLIGENCE' | 'AI' | 'USER'
  ) => void;
  currentUserId?: string | null;
  userEmail?: string | null;
  userDisplayName?: string | null;
}

const NAV_ITEMS: Array<{
  id: StudifyTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Home Dashboard', icon: Home },
  { id: 'library', label: 'Question Papers', icon: BookOpen },
  { id: 'workspace', label: 'Student Workspace', icon: FolderKanban },
  { id: 'predictor', label: 'Exam Predictor', icon: TrendingUp },
  { id: 'uploads', label: 'Upload & Resources', icon: Upload },
  { id: 'profile', label: 'Student Profile', icon: User },
];

export const StudifyModal: React.FC<StudifyModalProps> = ({
  onClose,
  onLog,
  currentUserId,
  userEmail,
  userDisplayName,
}) => {
  const [activeTab, setActiveTab] = useState<StudifyTabId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [state, setState] = useState<StudifyWorkspaceState>(() => ({
    profile: createDefaultStudifyProfile(userEmail, userDisplayName),
    papers: [],
    bookmarks: [],
    recentPaperIds: [],
    projects: [],
    quickCaptures: [],
    folders: [],
    predictorRuns: [],
    lastActiveProjectId: null,
    theme: 'light',
  }));
  const [hydrated, setHydrated] = useState(false);

  // Navigation & Deep-link helpers
  const [librarySearchQuery, setLibrarySearchQuery] = useState('');
  const [selectedLibraryPaper, setSelectedLibraryPaper] = useState<StudifyPaper | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [predictorPreselectedIds, setPredictorPreselectedIds] = useState<string[]>([]);

  // Overlays
  const [isCommandCenterOpen, setIsCommandCenterOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = useState(false);
  const [captureTitle, setCaptureTitle] = useState('');
  const [captureContent, setCaptureContent] = useState('');
  const [captureType, setCaptureType] = useState<StudifyQuickCaptureType>('thought');
  const [captureProjectId, setCaptureProjectId] = useState<string>('');
  const [captureTags, setCaptureTags] = useState('');

  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  // Load user-scoped Studify data on mount / auth change
  useEffect(() => {
    let active = true;
    (async () => {
      const loaded = await loadPrivateStudifyState(currentUserId, userEmail, userDisplayName);
      if (!active) return;
      setState(loaded);
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, [currentUserId, userEmail, userDisplayName]);

  // Ctrl+K / Cmd+K shortcut for Command Center inside Studify
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandCenterOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (isCommandCenterOpen) setIsCommandCenterOpen(false);
        else if (isQuickCaptureOpen) setIsQuickCaptureOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCommandCenterOpen, isQuickCaptureOpen]);

  const updateAndPersist = useCallback(
    (updater: (prev: StudifyWorkspaceState) => StudifyWorkspaceState) => {
      setState((prev) => {
        const next = updater(prev);
        void savePrivateStudifyState(next, currentUserId);
        return next;
      });
    },
    [currentUserId]
  );

  // Merge user-uploaded papers cleanly with curated Reference PYQs
  const allPapers = useMemo(() => {
    // Merge user notes/ratings if saved against reference papers, plus uploaded papers
    const userMap = new Map(state.papers.map((p) => [p.id, p]));
    const refs = REFERENCE_PYQ_CATALOG.map((ref) => {
      const override = userMap.get(ref.id);
      return override
        ? {
            ...ref,
            personalNotes: override.personalNotes,
            personalRating: override.personalRating,
          }
        : ref;
    });
    const uploads = state.papers.filter((p) => p.sourceType !== 'reference');
    return [...uploads, ...refs];
  }, [state.papers]);

  const userUploads = useMemo(
    () => state.papers.filter((p) => p.sourceType !== 'reference'),
    [state.papers]
  );

  const isDark = state.theme === 'dark';

  // Actions
  const handleOpenPaper = (paper: StudifyPaper) => {
    setSelectedLibraryPaper(paper);
    setActiveTab('library');
    updateAndPersist((prev) => ({
      ...prev,
      recentPaperIds: [paper.id, ...prev.recentPaperIds.filter((id) => id !== paper.id)].slice(
        0,
        20
      ),
    }));
  };

  const handleToggleBookmark = (paperId: string) => {
    const already = state.bookmarks.includes(paperId);
    updateAndPersist((prev) => ({
      ...prev,
      bookmarks: already
        ? prev.bookmarks.filter((id) => id !== paperId)
        : [paperId, ...prev.bookmarks],
    }));
    notify('info', already ? 'Removed from saved papers' : 'Saved paper to your bookmarks');
  };

  const handleAttachPaperToProject = (paperId: string, projectId: string) => {
    const proj = state.projects.find((p) => p.id === projectId);
    if (!proj) return;
    if (proj.paperIds.includes(paperId)) {
      notify('info', `Paper is already linked to "${proj.title}".`);
      return;
    }
    updateAndPersist((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId
          ? { ...p, paperIds: [paperId, ...p.paperIds], updatedAt: new Date().toISOString() }
          : p
      ),
    }));
    notify('success', `Linked paper to project "${proj.title}".`);
  };

  const handleUpdatePaperNote = (paperId: string, rating: number, notes: string) => {
    const targetPaper = allPapers.find((p) => p.id === paperId);
    if (!targetPaper) return;
    updateAndPersist((prev) => {
      const exists = prev.papers.some((p) => p.id === paperId);
      const nextPapers = exists
        ? prev.papers.map((p) =>
            p.id === paperId
              ? { ...p, personalRating: rating, personalNotes: notes, updatedAt: new Date().toISOString() }
              : p
          )
        : [
            {
              ...targetPaper,
              personalRating: rating,
              personalNotes: notes,
              updatedAt: new Date().toISOString(),
            },
            ...prev.papers,
          ];
      return { ...prev, papers: nextPapers };
    });
    setSelectedLibraryPaper((prev) =>
      prev && prev.id === paperId ? { ...prev, personalRating: rating, personalNotes: notes } : prev
    );
    notify('success', 'Saved personal paper notes & rating.');
  };

  const handleOpenProject = (projectId: string | null) => {
    setActiveProjectId(projectId);
    setActiveTab('workspace');
    if (projectId) {
      updateAndPersist((prev) => ({ ...prev, lastActiveProjectId: projectId }));
    }
  };

  const handleQuickCaptureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!captureContent.trim()) return;
    const item: StudifyQuickCapture = {
      id: `cap_${Date.now()}`,
      title: captureTitle.trim() || undefined,
      content: captureContent.trim(),
      type: captureType,
      projectId: captureProjectId || undefined,
      tags: captureTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      isResolved: false,
      createdAt: new Date().toISOString(),
    };
    updateAndPersist((prev) => ({
      ...prev,
      quickCaptures: [item, ...prev.quickCaptures],
    }));
    setCaptureTitle('');
    setCaptureContent('');
    setCaptureTags('');
    setIsQuickCaptureOpen(false);
    notify('success', 'Saved to Quick Capture Scratchpad.');
    onLog?.(`Studify: Captured ${item.type} note.`, 'SUCCESS');
  };

  const handleSendToPredictor = (paperId: string) => {
    setPredictorPreselectedIds((prev) => (prev.includes(paperId) ? prev : [...prev, paperId]));
    setActiveTab('predictor');
    notify('info', 'Added paper to Exam Predictor source selection.');
  };

  // Command Center filtered hits
  const commandHits = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    const matchedPapers = allPapers
      .filter((p) =>
        q
          ? `${p.title} ${p.subject} ${p.examBoard} ${p.year}`.toLowerCase().includes(q)
          : true
      )
      .slice(0, 5);
    const matchedProjects = state.projects
      .filter((proj) =>
        q ? `${proj.title} ${proj.subject} ${proj.examBoard}`.toLowerCase().includes(q) : true
      )
      .slice(0, 4);
    const matchedCaptures = state.quickCaptures
      .filter((c) => (q ? `${c.title || ''} ${c.content}`.toLowerCase().includes(q) : true))
      .slice(0, 4);
    return { matchedPapers, matchedProjects, matchedCaptures };
  }, [commandQuery, allPapers, state.projects, state.quickCaptures]);

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Home Dashboard';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-0 sm:p-3">
      <div
        className={`w-full h-full sm:max-w-[1440px] sm:max-h-[94vh] sm:rounded-2xl border shadow-2xl flex overflow-hidden font-sans ${
          isDark
            ? 'bg-[#090D16] border-slate-800 text-slate-100'
            : 'bg-[#F8FAFC] border-slate-300 text-slate-900'
        }`}
      >
        {/* Left Navigation Sidebar */}
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden lg:flex'
          } w-64 shrink-0 flex-col border-r ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-200'
          }`}
        >
          {/* Brand Header */}
          <div className={`px-4 py-4 border-b flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold tracking-tight">STUDIFY</div>
                <div className={`text-[10px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Learning &amp; Exam Platform
                </div>
              </div>
            </div>
            <button
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1 cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Primary Nav */}
          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.id === 'library') setSelectedLibraryPaper(null);
                    if (item.id === 'workspace') setActiveProjectId(null);
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : isDark
                      ? 'text-slate-300 hover:bg-slate-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <item.icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className={`my-3 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`} />

            <button
              onClick={() => {
                setCaptureProjectId(activeProjectId || '');
                setIsQuickCaptureOpen(true);
                setMobileNavOpen(false);
              }}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                isDark
                  ? 'border-slate-800 bg-slate-900 hover:bg-slate-800 text-amber-400'
                  : 'border-slate-200 bg-amber-50/70 hover:bg-amber-100/70 text-amber-800'
              }`}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>Quick Capture</span>
            </button>

            <button
              onClick={() => {
                setIsCommandCenterOpen(true);
                setMobileNavOpen(false);
              }}
              className={`w-full px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-between cursor-pointer ${
                isDark
                  ? 'border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <span className="flex items-center gap-2">
                <Command className="w-4 h-4 text-indigo-500" />
                <span>Command Center</span>
              </span>
              <span className="text-[10px] font-mono opacity-70">⌘K</span>
            </button>
          </nav>

          {/* Student Account Sync Footer */}
          <div className={`p-3 border-t text-[11px] ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
            <div className="flex items-center gap-1.5 font-semibold">
              {currentUserId ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{state.profile.name} · Synced</span>
                </>
              ) : (
                <>
                  <HardDrive className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="truncate">Local Browser Mode</span>
                </>
              )}
            </div>
            <div className="mt-0.5 truncate opacity-80">
              {state.profile.targetExam} · {state.profile.grade}
            </div>
          </div>
        </aside>

        {/* Main Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar */}
          <header
            className={`px-4 sm:px-6 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${
              isDark ? 'bg-slate-950/90 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold truncate">
                  Studify / {activeNavLabel}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setIsCommandCenterOpen(true)}
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  isDark
                    ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                    : 'border-slate-300 hover:bg-slate-50 text-slate-700'
                }`}
                title="Open Command Center (Ctrl+K)"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Jump to anything...</span>
                <span className="text-[10px] font-mono opacity-70 ml-1">⌘K</span>
              </button>

              <button
                onClick={() =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    theme: prev.theme === 'dark' ? 'light' : 'dark',
                  }))
                }
                className={`p-2 rounded-lg border cursor-pointer ${
                  isDark
                    ? 'border-slate-700 hover:bg-slate-800 text-amber-400'
                    : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                }`}
                title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                onClick={onClose}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                  isDark
                    ? 'border-slate-700 hover:bg-red-950/60 hover:border-red-500/60 text-slate-200'
                    : 'border-slate-300 hover:bg-red-50 hover:text-red-700 text-slate-700'
                }`}
                title="Close Studify and return to ISHAI"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">Close</span>
              </button>
            </div>
          </header>

          {/* Notification Toast */}
          {toast && (
            <div className="px-4 sm:px-6 pt-3">
              <div
                className={`rounded-lg border px-3.5 py-2 text-xs font-medium flex items-center justify-between gap-2 ${
                  toast.type === 'error'
                    ? 'bg-red-500/10 border-red-500/40 text-red-500'
                    : toast.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                    : 'bg-indigo-500/10 border-indigo-500/40 text-indigo-600 dark:text-indigo-400'
                }`}
              >
                <span className="flex items-center gap-2">
                  {toast.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  ) : toast.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 shrink-0" />
                  )}
                  <span>{toast.message}</span>
                </span>
                <button onClick={() => setToast(null)} className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Active Workspace Content */}
          <main className="flex-1 overflow-y-auto p-4 sm:p-6">
            {!hydrated ? (
              <div className="py-20 text-center text-sm opacity-60">Loading Studify workspace...</div>
            ) : activeTab === 'dashboard' ? (
              <StudifyDashboardView
                isDark={isDark}
                profile={state.profile}
                allPapers={allPapers}
                userPapers={userUploads}
                bookmarks={state.bookmarks}
                recentPaperIds={state.recentPaperIds}
                projects={state.projects}
                quickCaptures={state.quickCaptures}
                predictorCount={state.predictorRuns.length}
                onNavigate={(tab) => {
                  if (tab === 'library') setSelectedLibraryPaper(null);
                  setActiveTab(tab);
                }}
                onSearchLibrary={(q) => {
                  setLibrarySearchQuery(q);
                  setSelectedLibraryPaper(null);
                  setActiveTab('library');
                }}
                onOpenPaper={handleOpenPaper}
                onOpenProject={(pid) => handleOpenProject(pid)}
                onOpenQuickCapture={() => setIsQuickCaptureOpen(true)}
                onOpenCommandCenter={() => setIsCommandCenterOpen(true)}
              />
            ) : activeTab === 'library' ? (
              <StudifyLibraryView
                isDark={isDark}
                allPapers={allPapers}
                bookmarks={state.bookmarks}
                projects={state.projects}
                initialSearch={librarySearchQuery}
                selectedPaper={selectedLibraryPaper}
                currentUserId={currentUserId}
                onSelectPaper={(p) => {
                  if (p) handleOpenPaper(p);
                  else setSelectedLibraryPaper(null);
                }}
                onToggleBookmark={handleToggleBookmark}
                onAttachPaperToProject={handleAttachPaperToProject}
                onUpdatePaperNote={handleUpdatePaperNote}
                onSendToPredictor={handleSendToPredictor}
                onNotify={notify}
              />
            ) : activeTab === 'workspace' ? (
              <StudifyWorkspaceView
                isDark={isDark}
                projects={state.projects}
                allPapers={allPapers}
                quickCaptures={state.quickCaptures}
                activeProjectId={activeProjectId}
                lastActiveProjectId={state.lastActiveProjectId}
                currentUserId={currentUserId}
                onSelectProject={handleOpenProject}
                onCreateProject={(proj: StudifyProject) => {
                  updateAndPersist((prev) => ({
                    ...prev,
                    projects: [proj, ...prev.projects],
                    lastActiveProjectId: proj.id,
                  }));
                  onLog?.(`Studify: Created study project "${proj.title}".`, 'SUCCESS');
                }}
                onUpdateProject={(updated: StudifyProject) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    projects: prev.projects.map((p) => (p.id === updated.id ? updated : p)),
                  }))
                }
                onDeleteProject={(pid: string) => {
                  updateAndPersist((prev) => ({
                    ...prev,
                    projects: prev.projects.filter((p) => p.id !== pid),
                    lastActiveProjectId:
                      prev.lastActiveProjectId === pid ? null : prev.lastActiveProjectId,
                  }));
                  if (activeProjectId === pid) setActiveProjectId(null);
                  notify('info', 'Study project deleted.');
                }}
                onOpenPaper={handleOpenPaper}
                onOpenQuickCaptureModal={(pid) => {
                  setCaptureProjectId(pid || '');
                  setIsQuickCaptureOpen(true);
                }}
                onToggleCaptureResolved={(cid) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    quickCaptures: prev.quickCaptures.map((c) =>
                      c.id === cid ? { ...c, isResolved: !c.isResolved } : c
                    ),
                  }))
                }
                onDeleteCapture={(cid) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    quickCaptures: prev.quickCaptures.filter((c) => c.id !== cid),
                  }))
                }
                onNotify={notify}
              />
            ) : activeTab === 'predictor' ? (
              <StudifyExamPredictorView
                isDark={isDark}
                allPapers={allPapers}
                predictorRuns={state.predictorRuns}
                preselectedPaperIds={predictorPreselectedIds}
                onSavePredictorRun={(run: StudifyPredictorRun) => {
                  updateAndPersist((prev) => ({
                    ...prev,
                    predictorRuns: [run, ...prev.predictorRuns].slice(0, 20),
                  }));
                  onLog?.(
                    `Studify Exam Predictor: Generated pattern report for ${run.subject} (${run.confidenceScore}/100 confidence).`,
                    'INTELLIGENCE'
                  );
                }}
                onDeletePredictorRun={(runId) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    predictorRuns: prev.predictorRuns.filter((r) => r.id !== runId),
                  }))
                }
                onNotify={notify}
              />
            ) : activeTab === 'uploads' ? (
              <StudifyUploadsView
                isDark={isDark}
                userPapers={userUploads}
                folders={state.folders}
                projects={state.projects}
                currentUserId={currentUserId}
                onAddUploadedPaper={(paper) => {
                  updateAndPersist((prev) => ({
                    ...prev,
                    papers: [paper, ...prev.papers],
                  }));
                  onLog?.(`Studify: Uploaded "${paper.title}".`, 'SUCCESS');
                }}
                onDeleteUploadedPaper={(paperId) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    papers: prev.papers.filter((p) => p.id !== paperId),
                    bookmarks: prev.bookmarks.filter((id) => id !== paperId),
                    recentPaperIds: prev.recentPaperIds.filter((id) => id !== paperId),
                  }))
                }
                onMovePaperFolder={(paperId, folderId) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    papers: prev.papers.map((p) => (p.id === paperId ? { ...p, folderId } : p)),
                  }))
                }
                onCreateFolder={(name) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    folders: [
                      ...prev.folders,
                      { id: `sf_${Date.now()}`, name, createdAt: new Date().toISOString() },
                    ],
                  }))
                }
                onDeleteFolder={(folderId) =>
                  updateAndPersist((prev) => ({
                    ...prev,
                    folders: prev.folders.filter((f) => f.id !== folderId),
                    papers: prev.papers.map((p) =>
                      p.folderId === folderId ? { ...p, folderId: null } : p
                    ),
                  }))
                }
                onPreviewPaper={handleOpenPaper}
                onAttachPaperToProject={handleAttachPaperToProject}
                onSendToPredictor={handleSendToPredictor}
                onNotify={notify}
              />
            ) : (
              <StudifyProfileView
                isDark={isDark}
                profile={state.profile}
                isAuthenticated={Boolean(currentUserId)}
                stats={{
                  bookmarks: state.bookmarks.length,
                  uploads: userUploads.length,
                  projects: state.projects.length,
                  tasksCompleted: state.projects.reduce(
                    (s, p) => s + p.tasks.filter((t) => t.completed).length,
                    0
                  ),
                  captures: state.quickCaptures.length,
                  predictorRuns: state.predictorRuns.length,
                }}
                onSaveProfile={(next: StudifyProfile) => {
                  updateAndPersist((prev) => ({ ...prev, profile: next }));
                  onLog?.(`Studify: Updated student profile for ${next.name}.`, 'SUCCESS');
                }}
              />
            )}
          </main>
        </div>

        {/* Command Center Overlay */}
        {isCommandCenterOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-16 p-4">
            <div
              className={`w-full max-w-2xl rounded-xl border shadow-2xl overflow-hidden ${
                isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              <div className={`px-4 py-3 border-b flex items-center gap-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                <Command className="w-4 h-4 text-indigo-500 shrink-0" />
                <input
                  autoFocus
                  type="text"
                  value={commandQuery}
                  onChange={(e) => setCommandQuery(e.target.value)}
                  placeholder="Command Center: search papers, projects, captures, or navigate..."
                  className="flex-1 bg-transparent text-sm focus:outline-none"
                />
                <button onClick={() => setIsCommandCenterOpen(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4 text-xs">
                <div>
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider opacity-60">
                    Quick Navigation
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {NAV_ITEMS.map((nav) => (
                      <button
                        key={nav.id}
                        onClick={() => {
                          setActiveTab(nav.id);
                          setIsCommandCenterOpen(false);
                        }}
                        className={`px-2.5 py-2 rounded-lg text-left font-semibold flex items-center gap-2 cursor-pointer ${
                          isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                        }`}
                      >
                        <nav.icon className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{nav.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {commandHits.matchedProjects.length > 0 && (
                  <div>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider opacity-60">
                      Study Projects
                    </div>
                    {commandHits.matchedProjects.map((proj) => (
                      <button
                        key={proj.id}
                        onClick={() => {
                          handleOpenProject(proj.id);
                          setIsCommandCenterOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between cursor-pointer ${
                          isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="font-semibold truncate">{proj.title}</span>
                        <ArrowRight className="w-3.5 h-3.5 opacity-60" />
                      </button>
                    ))}
                  </div>
                )}

                {commandHits.matchedPapers.length > 0 && (
                  <div>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider opacity-60">
                      Question Papers
                    </div>
                    {commandHits.matchedPapers.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => {
                          handleOpenPaper(p);
                          setIsCommandCenterOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between cursor-pointer ${
                          isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-semibold">{p.title}</span>{' '}
                          <span className="opacity-60 font-mono">({p.examBoard} · {p.year})</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {commandHits.matchedCaptures.length > 0 && (
                  <div>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider opacity-60">
                      Quick Captures
                    </div>
                    {commandHits.matchedCaptures.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setActiveTab('workspace');
                          setIsCommandCenterOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg text-left truncate cursor-pointer ${
                          isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                        }`}
                      >
                        <span className="font-mono uppercase text-amber-500 mr-2">[{c.type}]</span>
                        <span>{c.title || c.content}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Quick Capture Modal */}
        {isQuickCaptureOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div
              className={`w-full max-w-md rounded-xl border p-5 space-y-4 ${
                isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-amber-500" />
                  <span>Quick Capture</span>
                </h3>
                <button onClick={() => setIsQuickCaptureOpen(false)} className="cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleQuickCaptureSubmit} className="space-y-3 text-xs">
                <div className="grid grid-cols-4 gap-1.5">
                  {(['thought', 'formula', 'doubt', 'resource'] as StudifyQuickCaptureType[]).map(
                    (t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setCaptureType(t)}
                        className={`py-1.5 rounded-lg border font-semibold cursor-pointer ${
                          captureType === t
                            ? 'bg-amber-600 text-white border-amber-600'
                            : isDark
                            ? 'border-slate-700 text-slate-300'
                            : 'border-slate-300 text-slate-700'
                        }`}
                      >
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </button>
                    )
                  )}
                </div>

                <input
                  type="text"
                  value={captureTitle}
                  onChange={(e) => setCaptureTitle(e.target.value)}
                  placeholder="Optional title (e.g. Lenz Law Sign Rule)"
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'
                  }`}
                />

                <textarea
                  required
                  rows={4}
                  value={captureContent}
                  onChange={(e) => setCaptureContent(e.target.value)}
                  placeholder="Capture a formula, doubt, revision reminder, or resource snippet..."
                  className={`w-full px-3 py-2 rounded-lg border resize-none ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'
                  }`}
                />

                {state.projects.length > 0 && (
                  <select
                    value={captureProjectId}
                    onChange={(e) => setCaptureProjectId(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border ${
                      isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'
                    }`}
                  >
                    <option value="">No linked project (General Scratchpad)</option>
                    {state.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        Link to: {p.title}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={captureTags}
                  onChange={(e) => setCaptureTags(e.target.value)}
                  placeholder="Tags (comma-separated)"
                  className={`w-full px-3 py-2 rounded-lg border ${
                    isDark ? 'bg-slate-950 border-slate-800' : 'bg-white border-slate-300'
                  }`}
                />

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsQuickCaptureOpen(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
                  >
                    Save Capture
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
