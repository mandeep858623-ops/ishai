import React, { useState } from 'react';
import {
  BookOpen,
  Bookmark,
  FolderKanban,
  Upload,
  TrendingUp,
  Search,
  Sparkles,
  Clock,
  FileText,
  ArrowRight,
  Zap,
  Command,
  Plus,
  ExternalLink,
  CheckCircle2,
  GraduationCap,
} from 'lucide-react';
import {
  StudifyPaper,
  StudifyProfile,
  StudifyProject,
  StudifyQuickCapture,
} from '../../services/studifyStorage';

export type StudifyTabId =
  | 'dashboard'
  | 'library'
  | 'workspace'
  | 'predictor'
  | 'uploads'
  | 'profile';

interface StudifyDashboardViewProps {
  isDark: boolean;
  profile: StudifyProfile;
  allPapers: StudifyPaper[];
  userPapers: StudifyPaper[];
  bookmarks: string[];
  recentPaperIds: string[];
  projects: StudifyProject[];
  quickCaptures: StudifyQuickCapture[];
  predictorCount: number;
  onNavigate: (tab: StudifyTabId) => void;
  onSearchLibrary: (query: string) => void;
  onOpenPaper: (paper: StudifyPaper) => void;
  onOpenProject: (projectId: string) => void;
  onOpenQuickCapture: () => void;
  onOpenCommandCenter: () => void;
}

export const StudifyDashboardView: React.FC<StudifyDashboardViewProps> = ({
  isDark,
  profile,
  allPapers,
  userPapers,
  bookmarks,
  recentPaperIds,
  projects,
  quickCaptures,
  predictorCount,
  onNavigate,
  onSearchLibrary,
  onOpenPaper,
  onOpenProject,
  onOpenQuickCapture,
  onOpenCommandCenter,
}) => {
  const [dashQuery, setDashQuery] = useState('');

  const recentPapers = recentPaperIds
    .map((id) => allPapers.find((p) => p.id === id))
    .filter((p): p is StudifyPaper => Boolean(p))
    .slice(0, 5);

  const savedPapers = bookmarks
    .map((id) => allPapers.find((p) => p.id === id))
    .filter((p): p is StudifyPaper => Boolean(p))
    .slice(0, 5);

  const activeProjects = projects.filter((p) => p.status === 'active').slice(0, 4);
  const recentUploads = userPapers.slice(0, 5);

  const studyResources = projects.flatMap((proj) =>
    (proj.resources || []).map((res) => ({
      ...res,
      projectTitle: proj.title,
      projectId: proj.id,
    }))
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchLibrary(dashQuery.trim());
  };

  const cardBg = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';
  const rowHover = isDark
    ? 'hover:bg-slate-800/70 border-slate-800/80'
    : 'hover:bg-slate-50 border-slate-100';

  return (
    <div className="space-y-6">
      {/* Welcome Banner + Student Profile Summary */}
      <div
        className={`rounded-xl border p-5 sm:p-6 ${
          isDark
            ? 'bg-gradient-to-br from-slate-900 via-indigo-950/50 to-slate-900 border-indigo-500/30'
            : 'bg-gradient-to-br from-indigo-50/90 via-white to-emerald-50/70 border-indigo-200/80'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
              <GraduationCap className="w-4 h-4" />
              <span>Studify Learning &amp; Examination Platform</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              Welcome back, {profile.name || 'Student'}
            </h1>
            <p className={`text-sm ${mutedText}`}>
              Target: <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{profile.targetExam}</strong> ·{' '}
              <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{profile.grade}</strong> ·{' '}
              Exam Year <span className="font-mono tabular-nums">{profile.targetYear}</span>
              {profile.institution ? ` · ${profile.institution}` : ''}
            </p>
            {profile.subjects.length > 0 && (
              <p className={`text-xs ${mutedText}`}>
                Subjects: {profile.subjects.join(' · ')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={onOpenQuickCapture}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-slate-800 border-slate-700 hover:bg-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-800'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>Quick Capture</span>
            </button>

            <button
              onClick={onOpenCommandCenter}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'bg-slate-800 border-slate-700 hover:bg-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-800'
              }`}
            >
              <Command className="w-3.5 h-3.5 text-indigo-500" />
              <span>Command Center</span>
              <span className={`text-[10px] font-mono ${mutedText}`}>Ctrl+K</span>
            </button>

            <button
              onClick={() => onNavigate('predictor')}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Open Exam Predictor</span>
            </button>
          </div>
        </div>

        {/* Dashboard Search Bar */}
        <form onSubmit={handleSearchSubmit} className="mt-5 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${mutedText}`} />
            <input
              type="text"
              value={dashQuery}
              onChange={(e) => setDashQuery(e.target.value)}
              placeholder="Search question papers by subject, topic, board, or year (e.g. Physics, Integration, CBSE 2024)..."
              className={`w-full pl-10 pr-4 py-2.5 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                isDark
                  ? 'bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-500'
                  : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400'
              }`}
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:opacity-90 text-white text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            Search Library
          </button>
        </form>
      </div>

      {/* Real Activity Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          onClick={() => onNavigate('library')}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${cardBg} hover:border-indigo-400`}
        >
          <div className="flex items-center justify-between text-xs font-medium mb-2">
            <span className={mutedText}>Saved Papers</span>
            <Bookmark className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums">{bookmarks.length}</div>
          <div className={`text-xs mt-1 ${mutedText} tabular-nums`}>
            of {allPapers.length} in library
          </div>
        </button>

        <button
          onClick={() => onNavigate('workspace')}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${cardBg} hover:border-emerald-400`}
        >
          <div className="flex items-center justify-between text-xs font-medium mb-2">
            <span className={mutedText}>Active Study Projects</span>
            <FolderKanban className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums">
            {projects.filter((p) => p.status === 'active').length}
          </div>
          <div className={`text-xs mt-1 ${mutedText} tabular-nums`}>
            {quickCaptures.length} quick captures saved
          </div>
        </button>

        <button
          onClick={() => onNavigate('uploads')}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${cardBg} hover:border-cyan-400`}
        >
          <div className="flex items-center justify-between text-xs font-medium mb-2">
            <span className={mutedText}>Your Uploads &amp; Docs</span>
            <Upload className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums">{userPapers.length}</div>
          <div className={`text-xs mt-1 ${mutedText}`}>Stored privately in your workspace</div>
        </button>

        <button
          onClick={() => onNavigate('predictor')}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${cardBg} hover:border-violet-400`}
        >
          <div className="flex items-center justify-between text-xs font-medium mb-2">
            <span className={mutedText}>Predictor Reports</span>
            <Sparkles className="w-4 h-4 text-violet-500" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums">{predictorCount}</div>
          <div className={`text-xs mt-1 ${mutedText}`}>Pattern analysis runs</div>
        </button>
      </div>

      {/* Quick-Access Navigation Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Question Paper Library',
            sub: 'Browse, preview & bookmark',
            icon: BookOpen,
            tab: 'library' as StudifyTabId,
            accent: 'text-indigo-500',
          },
          {
            label: 'Student Workspace',
            sub: 'Projects, tasks & notes',
            icon: FolderKanban,
            tab: 'workspace' as StudifyTabId,
            accent: 'text-emerald-500',
          },
          {
            label: 'Exam Predictor',
            sub: 'Topic weight & mock drill',
            icon: TrendingUp,
            tab: 'predictor' as StudifyTabId,
            accent: 'text-violet-500',
          },
          {
            label: 'Upload Papers & Docs',
            sub: 'PDF & multi-photo capture',
            icon: Upload,
            tab: 'uploads' as StudifyTabId,
            accent: 'text-cyan-500',
          },
        ].map((item) => (
          <button
            key={item.tab}
            onClick={() => onNavigate(item.tab)}
            className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer flex items-start gap-3 ${cardBg} hover:border-indigo-400`}
          >
            <item.icon className={`w-5 h-5 shrink-0 mt-0.5 ${item.accent}`} />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{item.label}</div>
              <div className={`text-[11px] truncate mt-0.5 ${mutedText}`}>{item.sub}</div>
            </div>
          </button>
        ))}
      </div>

      {/* Two-Column Dashboard Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Recently Opened Papers */}
        <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-500" />
              <h2 className="text-sm font-bold">Recently Opened Papers</h2>
            </div>
            <button
              onClick={() => onNavigate('library')}
              className="text-xs font-semibold text-indigo-500 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Browse All</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {recentPapers.length === 0 ? (
            <div className={`py-6 text-center text-xs ${mutedText}`}>
              <p>You have not opened any question papers yet.</p>
              <button
                onClick={() => onNavigate('library')}
                className="mt-2.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold cursor-pointer"
              >
                Explore Question Paper Library
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {recentPapers.map((paper) => (
                <button
                  key={paper.id}
                  onClick={() => onOpenPaper(paper)}
                  className={`w-full text-left py-2.5 px-2 rounded-lg transition-colors flex items-center justify-between gap-3 cursor-pointer ${rowHover}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{paper.title}</div>
                    <div className={`text-[11px] mt-0.5 ${mutedText} tabular-nums`}>
                      {paper.examBoard} · {paper.grade} · {paper.subject} · {paper.year}
                    </div>
                  </div>
                  <ArrowRight className={`w-3.5 h-3.5 shrink-0 ${mutedText}`} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Saved Question Papers */}
        <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-amber-500" />
              <h2 className="text-sm font-bold">Saved Question Papers</h2>
            </div>
            <span className={`text-xs font-mono tabular-nums ${mutedText}`}>
              {bookmarks.length} bookmarked
            </span>
          </div>
          {savedPapers.length === 0 ? (
            <div className={`py-6 text-center text-xs ${mutedText}`}>
              <p>Bookmark papers in the Library for quick pre-exam revision.</p>
              <button
                onClick={() => onNavigate('library')}
                className="mt-2.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                Go to Library
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
              {savedPapers.map((paper) => (
                <button
                  key={paper.id}
                  onClick={() => onOpenPaper(paper)}
                  className={`w-full text-left py-2.5 px-2 rounded-lg transition-colors flex items-center justify-between gap-3 cursor-pointer ${rowHover}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{paper.title}</div>
                    <div className={`text-[11px] mt-0.5 ${mutedText} tabular-nums`}>
                      {paper.examBoard} · {paper.subject} · {paper.totalMarks} Marks
                    </div>
                  </div>
                  <Bookmark className="w-3.5 h-3.5 text-amber-500 shrink-0 fill-amber-500" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Study Projects */}
        <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-emerald-500" />
              <h2 className="text-sm font-bold">Active Study Projects</h2>
            </div>
            <button
              onClick={() => onNavigate('workspace')}
              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Workspace</span>
            </button>
          </div>
          {activeProjects.length === 0 ? (
            <div className={`py-6 text-center text-xs ${mutedText}`}>
              <p>Create a study project to organize chapters, tasks, notes, and attached papers.</p>
              <button
                onClick={() => onNavigate('workspace')}
                className="mt-2.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
              >
                Create First Project
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeProjects.map((proj) => {
                const done = proj.tasks.filter((t) => t.completed).length;
                const total = proj.tasks.length;
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                return (
                  <button
                    key={proj.id}
                    onClick={() => onOpenProject(proj.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-slate-950/60 border-slate-800 hover:border-emerald-500/50'
                        : 'bg-slate-50/70 border-slate-200 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">{proj.title}</span>
                      <span className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
                        {done}/{total} tasks
                      </span>
                    </div>
                    <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                      {proj.subject || 'General'} · {proj.paperIds.length} papers · {proj.notes.length} notes
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Uploads & Saved Study Resources */}
        <div className={`rounded-xl border p-4 sm:p-5 ${cardBg}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-cyan-500" />
              <h2 className="text-sm font-bold">Recent Uploads &amp; Study Resources</h2>
            </div>
            <button
              onClick={() => onNavigate('uploads')}
              className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Manage Files</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {recentUploads.length === 0 && studyResources.length === 0 ? (
            <div className={`py-6 text-center text-xs ${mutedText}`}>
              <p>Upload your own past papers, PDF notes, or add study links inside projects.</p>
              <button
                onClick={() => onNavigate('uploads')}
                className="mt-2.5 px-3 py-1.5 rounded-lg bg-cyan-600 text-white font-semibold cursor-pointer"
              >
                Upload PDF or Notes
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {recentUploads.slice(0, 3).map((up) => (
                <button
                  key={up.id}
                  onClick={() => onOpenPaper(up)}
                  className={`w-full text-left py-2 px-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${rowHover}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{up.title}</div>
                    <div className={`text-[11px] ${mutedText} tabular-nums`}>
                      Uploaded · {up.subject} · {up.pageCount} page{up.pageCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  <CheckCircle2 className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                </button>
              ))}

              {studyResources.slice(0, 3).map((res) => (
                <button
                  key={res.id}
                  onClick={() => onOpenProject(res.projectId)}
                  className={`w-full text-left py-2 px-2.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer ${rowHover}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{res.title}</div>
                    <div className={`text-[11px] ${mutedText}`}>
                      Resource ({res.type}) · Project: {res.projectTitle}
                    </div>
                  </div>
                  <ExternalLink className={`w-3.5 h-3.5 shrink-0 ${mutedText}`} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
