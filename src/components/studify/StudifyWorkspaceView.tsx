import React, { useEffect, useRef, useState } from 'react';
import {
  FolderKanban,
  Plus,
  CheckSquare,
  Square,
  Trash2,
  FileText,
  StickyNote,
  Link2,
  Download,
  Pin,
  ExternalLink,
  Upload,
  Eye,
  X,
  ChevronLeft,
  Zap,
  CheckCircle2,
  Paperclip,
  Play,
} from 'lucide-react';
import {
  StudifyNoteAttachment,
  StudifyNoteAttachmentPage,
  StudifyPaper,
  StudifyProject,
  StudifyProjectColor,
  StudifyProjectNote,
  StudifyProjectResource,
  StudifyProjectTask,
  StudifyQuickCapture,
  StudifyQuickCaptureType,
  deleteStudifyBlob,
  loadStudifyBlob,
  saveStudifyBlob,
} from '../../services/studifyStorage';
import { STUDIFY_BOARDS, STUDIFY_SUBJECTS } from '../../services/studifyCatalog';
import {
  downloadProjectSummaryTxt,
  downloadStudifyPaper,
  formatBytes,
  validateUploadedBytes,
} from '../../services/studifyEngine';

interface StudifyWorkspaceViewProps {
  isDark: boolean;
  projects: StudifyProject[];
  allPapers: StudifyPaper[];
  quickCaptures: StudifyQuickCapture[];
  activeProjectId: string | null;
  lastActiveProjectId: string | null;
  currentUserId?: string | null;
  onSelectProject: (projectId: string | null) => void;
  onCreateProject: (project: StudifyProject) => void;
  onUpdateProject: (project: StudifyProject) => void;
  onDeleteProject: (projectId: string) => void;
  onOpenPaper: (paper: StudifyPaper) => void;
  onOpenQuickCaptureModal: (defaultProjectId?: string) => void;
  onToggleCaptureResolved: (captureId: string) => void;
  onDeleteCapture: (captureId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const COLOR_BAR_CLASS: Record<StudifyProjectColor, string> = {
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  cyan: 'bg-cyan-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
};

export const StudifyWorkspaceView: React.FC<StudifyWorkspaceViewProps> = ({
  isDark,
  projects,
  allPapers,
  quickCaptures,
  activeProjectId,
  lastActiveProjectId,
  currentUserId,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onOpenPaper,
  onOpenQuickCaptureModal,
  onToggleCaptureResolved,
  onDeleteCapture,
  onNotify,
}) => {
  const [workspaceSection, setWorkspaceSection] = useState<'projects' | 'captures'>('projects');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [captureFilter, setCaptureFilter] = useState<'all' | StudifyQuickCaptureType>('all');

  // Create Project Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState('Mathematics');
  const [newBoard, setNewBoard] = useState('CBSE');
  const [newTargetExam, setNewTargetExam] = useState('');
  const [newTargetDate, setNewTargetDate] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newColor, setNewColor] = useState<StudifyProjectColor>('indigo');

  // Inside Active Project Detail View
  const [detailTab, setDetailTab] = useState<'tasks' | 'papers' | 'notes' | 'resources'>('tasks');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<'high' | 'medium' | 'low'>('medium');
  const [newTaskDue, setNewTaskDue] = useState('');

  const [attachPaperSelect, setAttachPaperSelect] = useState('');

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteTags, setNoteTags] = useState('');

  const [resTitle, setResTitle] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [resType, setResType] = useState<StudifyProjectResource['type']>('link');
  const [resNotes, setResNotes] = useState('');

  // Note attachment viewer
  const [viewingAttachment, setViewingAttachment] = useState<StudifyNoteAttachment | null>(null);
  const [attachmentUrls, setAttachmentUrls] = useState<Array<{ url: string; mimeType: string; fileName: string }>>([]);
  const [uploadingNoteScan, setUploadingNoteScan] = useState(false);
  const noteAttachmentInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!viewingAttachment) {
      setAttachmentUrls([]);
      return;
    }
    let cancelled = false;
    const created: string[] = [];
    (async () => {
      const loaded = await Promise.all(
        viewingAttachment.pages.map((pg) => loadStudifyBlob(pg.blobId, currentUserId))
      );
      if (cancelled) return;
      const list = loaded
        .filter((b): b is NonNullable<typeof b> => b !== null)
        .map((b) => {
          const url = URL.createObjectURL(new Blob([b.bytes.slice(0).buffer], { type: b.mimeType }));
          created.push(url);
          return { url, mimeType: b.mimeType, fileName: b.fileName };
        });
      setAttachmentUrls(list);
    })();
    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [viewingAttachment, currentUserId]);

  const cardBg = isDark ? 'bg-slate-900/80 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const resumeProject = !activeProject && lastActiveProjectId
    ? projects.find((p) => p.id === lastActiveProjectId) || null
    : null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const now = new Date().toISOString();
    const created: StudifyProject = {
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: newTitle.trim(),
      subject: newSubject.trim() || 'General',
      examBoard: newBoard,
      targetExam: newTargetExam.trim() || `${newBoard} Examination`,
      targetDate: newTargetDate || undefined,
      color: newColor,
      description: newDescription.trim(),
      status: 'active',
      paperIds: [],
      tasks: [],
      notes: [],
      noteAttachments: [],
      resources: [],
      createdAt: now,
      updatedAt: now,
    };
    onCreateProject(created);
    setNewTitle('');
    setNewTargetExam('');
    setNewTargetDate('');
    setNewDescription('');
    setIsCreateOpen(false);
    onSelectProject(created.id);
    onNotify('success', `Created study project "${created.title}"`);
  };

  // ============================================================================
  // Active Project Workspace Detail View
  // ============================================================================
  if (activeProject) {
    const linkedPapers = activeProject.paperIds
      .map((pid) => allPapers.find((p) => p.id === pid))
      .filter((p): p is StudifyPaper => Boolean(p));

    const unlinkedPapers = allPapers.filter((p) => !activeProject.paperIds.includes(p.id));
    const completedCount = activeProject.tasks.filter((t) => t.completed).length;

    const patchProject = (partial: Partial<StudifyProject>) => {
      onUpdateProject({
        ...activeProject,
        ...partial,
        updatedAt: new Date().toISOString(),
      });
    };

    const handleAddTask = (e: React.FormEvent) => {
      e.preventDefault();
      if (!newTaskTitle.trim()) return;
      const task: StudifyProjectTask = {
        id: `t_${Date.now()}`,
        title: newTaskTitle.trim(),
        completed: false,
        priority: newTaskPriority,
        dueDate: newTaskDue || undefined,
      };
      patchProject({ tasks: [task, ...activeProject.tasks] });
      setNewTaskTitle('');
      setNewTaskDue('');
    };

    const handleAddNote = (e: React.FormEvent) => {
      e.preventDefault();
      if (!noteTitle.trim() && !noteContent.trim()) return;
      const note: StudifyProjectNote = {
        id: `n_${Date.now()}`,
        title: noteTitle.trim() || 'Untitled Study Note',
        content: noteContent.trim(),
        tags: noteTags.split(',').map((t) => t.trim()).filter(Boolean),
        isPinned: false,
        updatedAt: new Date().toISOString(),
      };
      patchProject({ notes: [note, ...activeProject.notes] });
      setNoteTitle('');
      setNoteContent('');
      setNoteTags('');
      onNotify('success', 'Saved note to project.');
    };

    const handleUploadNoteAttachment = async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setUploadingNoteScan(true);
      try {
        const list = Array.from(files);
        const attId = `att_${Date.now()}`;
        const pages: StudifyNoteAttachmentPage[] = [];
        for (let i = 0; i < list.length; i += 1) {
          const f = list[i];
          const bytes = new Uint8Array(await f.arrayBuffer());
          const val = await validateUploadedBytes(f.name, f.type, bytes);
          if (!val.ok) throw new Error(val.error || `Unsupported file "${f.name}"`);
          const blobId = `${attId}_p_${i}`;
          await saveStudifyBlob(blobId, bytes, f.type || 'application/pdf', f.name, currentUserId);
          pages.push({
            id: `${attId}_${i}`,
            fileName: f.name,
            mimeType: f.type || (val.kind === 'pdf' ? 'application/pdf' : 'image/jpeg'),
            sizeBytes: bytes.length,
            blobId,
          });
        }

        const isPdf = list.length === 1 && list[0].name.toLowerCase().endsWith('.pdf');
        const att: StudifyNoteAttachment = {
          id: attId,
          title: list[0].name.replace(/\.[^.]+$/, ''),
          kind: isPdf ? 'pdf' : 'photo-set',
          pages,
          createdAt: new Date().toISOString(),
        };
        patchProject({ noteAttachments: [att, ...(activeProject.noteAttachments || [])] });
        onNotify('success', `Attached "${att.title}" (${pages.length} file${pages.length > 1 ? 's' : ''}).`);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Failed to attach note scan.');
      } finally {
        setUploadingNoteScan(false);
        if (noteAttachmentInputRef.current) noteAttachmentInputRef.current.value = '';
      }
    };

    const handleDeleteNoteAttachment = async (att: StudifyNoteAttachment) => {
      await Promise.all(att.pages.map((p) => deleteStudifyBlob(p.blobId, currentUserId).catch(() => {})));
      patchProject({
        noteAttachments: (activeProject.noteAttachments || []).filter((a) => a.id !== att.id),
      });
    };

    const handleAddResource = (e: React.FormEvent) => {
      e.preventDefault();
      if (!resTitle.trim() || !resUrl.trim()) return;
      const resource: StudifyProjectResource = {
        id: `res_${Date.now()}`,
        title: resTitle.trim(),
        url: resUrl.trim().startsWith('http') ? resUrl.trim() : `https://${resUrl.trim()}`,
        type: resType,
        notes: resNotes.trim() || undefined,
      };
      patchProject({ resources: [resource, ...activeProject.resources] });
      setResTitle('');
      setResUrl('');
      setResNotes('');
    };

    return (
      <div className="space-y-5">
        {/* Top Bar & Project Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => onSelectProject(null)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-100 text-slate-800'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
            <span>All Study Projects</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onOpenQuickCaptureModal(activeProject.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>Quick Capture Here</span>
            </button>

            <button
              onClick={() => {
                downloadProjectSummaryTxt(activeProject, linkedPapers);
                onNotify('success', 'Exported project summary (.txt)');
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Download className="w-3.5 h-3.5 text-indigo-500" />
              <span>Export Summary (.txt)</span>
            </button>

            <select
              value={activeProject.status}
              onChange={(e) => patchProject({ status: e.target.value as StudifyProject['status'] })}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${inputBg}`}
            >
              <option value="active">Status: Active</option>
              <option value="completed">Status: Completed</option>
              <option value="archived">Status: Archived</option>
            </select>
          </div>
        </div>

        <div className={`rounded-xl border overflow-hidden ${cardBg}`}>
          <div className={`h-1.5 w-full ${COLOR_BAR_CLASS[activeProject.color] || 'bg-indigo-500'}`} />
          <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className={`text-xs font-semibold uppercase tracking-wider ${mutedText}`}>
                {activeProject.subject} · {activeProject.examBoard}
                {activeProject.targetDate ? ` · Target ${activeProject.targetDate}` : ''}
              </div>
              <h2 className="text-xl font-bold">{activeProject.title}</h2>
              {activeProject.description && (
                <p className={`text-xs max-w-2xl ${mutedText}`}>{activeProject.description}</p>
              )}
            </div>
            <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
              <div>
                <div className={mutedText}>Tasks</div>
                <div className="font-bold text-sm">{completedCount}/{activeProject.tasks.length}</div>
              </div>
              <div>
                <div className={mutedText}>Papers</div>
                <div className="font-bold text-sm">{linkedPapers.length}</div>
              </div>
              <div>
                <div className={mutedText}>Notes</div>
                <div className="font-bold text-sm">
                  {activeProject.notes.length + (activeProject.noteAttachments?.length || 0)}
                </div>
              </div>
            </div>
          </div>

          {/* Sub-navigation Tabs */}
          <div className={`px-5 border-t flex items-center gap-1 overflow-x-auto ${isDark ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50/70'}`}>
            {(
              [
                { id: 'tasks', label: `Tasks & Milestones (${activeProject.tasks.length})` },
                { id: 'papers', label: `Linked Question Papers (${linkedPapers.length})` },
                {
                  id: 'notes',
                  label: `Notes & Attachments (${activeProject.notes.length + (activeProject.noteAttachments?.length || 0)})`,
                },
                { id: 'resources', label: `Resources (${activeProject.resources.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setDetailTab(tab.id)}
                className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  detailTab === tab.id
                    ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                    : `border-transparent ${mutedText} hover:text-slate-900 dark:hover:text-slate-200`
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab 1: Tasks & Milestones */}
        {detailTab === 'tasks' && (
          <div className={`rounded-xl border p-5 space-y-4 ${cardBg}`}>
            <form onSubmit={handleAddTask} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add milestone or chapter revision task (e.g. Solve 2023 Gauss Law numericals)..."
                className={`flex-1 px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              />
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as StudifyProjectTask['priority'])}
                className={`px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
              >
                <option value="high">High Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="low">Low Priority</option>
              </select>
              <input
                type="date"
                value={newTaskDue}
                onChange={(e) => setNewTaskDue(e.target.value)}
                className={`px-2.5 py-2 rounded-lg border text-xs font-mono ${inputBg}`}
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Task</span>
              </button>
            </form>

            {activeProject.tasks.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedText}`}>No tasks added yet. Break down your syllabus above.</div>
            ) : (
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                {activeProject.tasks.map((task) => (
                  <div key={task.id} className="py-2.5 flex items-center justify-between gap-3">
                    <button
                      onClick={() =>
                        patchProject({
                          tasks: activeProject.tasks.map((t) =>
                            t.id === task.id ? { ...t, completed: !t.completed } : t
                          ),
                        })
                      }
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      {task.completed ? (
                        <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <Square className={`w-4 h-4 shrink-0 ${mutedText}`} />
                      )}
                      <span className={`text-xs font-medium truncate ${task.completed ? 'line-through opacity-55' : ''}`}>
                        {task.title}
                      </span>
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-mono tabular-nums">
                      <span
                        className={
                          task.priority === 'high'
                            ? 'text-red-500 font-semibold'
                            : task.priority === 'medium'
                            ? 'text-amber-500'
                            : mutedText
                        }
                      >
                        {task.priority.toUpperCase()}
                      </span>
                      {task.dueDate && <span className={mutedText}>{task.dueDate}</span>}
                      <button
                        onClick={() =>
                          patchProject({
                            tasks: activeProject.tasks.filter((t) => t.id !== task.id),
                          })
                        }
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                        title="Delete task"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Linked Question Papers */}
        {detailTab === 'papers' && (
          <div className={`rounded-xl border p-5 space-y-4 ${cardBg}`}>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                value={attachPaperSelect || unlinkedPapers[0]?.id || ''}
                onChange={(e) => setAttachPaperSelect(e.target.value)}
                className={`flex-1 px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              >
                {unlinkedPapers.length === 0 ? (
                  <option value="">All library papers are already linked</option>
                ) : (
                  unlinkedPapers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.examBoard} · {p.year})
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={unlinkedPapers.length === 0}
                onClick={() => {
                  const target = attachPaperSelect || unlinkedPapers[0]?.id;
                  if (target && !activeProject.paperIds.includes(target)) {
                    patchProject({ paperIds: [target, ...activeProject.paperIds] });
                    setAttachPaperSelect('');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                Link Paper to Project
              </button>
            </div>

            {linkedPapers.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedText}`}>No question papers linked yet. Select a paper above or link one from the Library.</div>
            ) : (
              <div className="space-y-2.5">
                {linkedPapers.map((paper) => (
                  <div
                    key={paper.id}
                    className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 ${
                      isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{paper.title}</div>
                      <div className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
                        {paper.examBoard} · {paper.grade} · {paper.subject} · {paper.year}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onOpenPaper(paper)}
                        className="px-2.5 py-1 rounded bg-indigo-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Preview</span>
                      </button>
                      <button
                        onClick={() => downloadStudifyPaper(paper, currentUserId)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                        title="Download"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          patchProject({
                            paperIds: activeProject.paperIds.filter((id) => id !== paper.id),
                          })
                        }
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:text-red-500 cursor-pointer"
                        title="Unlink paper"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Study Notes + Backed-up PDF/Photo Note Attachments */}
        {detailTab === 'notes' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className={`lg:col-span-5 rounded-xl border p-4 space-y-3 ${cardBg}`}>
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <StickyNote className="w-4 h-4 text-amber-500" />
                <span>Write Study Note</span>
              </h3>
              <form onSubmit={handleAddNote} className="space-y-2.5">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note heading (e.g. Lens Maker Formula Derivations)"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
                />
                <textarea
                  rows={5}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write formulas, key definitions, or summary bullets..."
                  className={`w-full px-3 py-2 rounded-lg border text-xs resize-y ${inputBg}`}
                />
                <input
                  type="text"
                  value={noteTags}
                  onChange={(e) => setNoteTags(e.target.value)}
                  placeholder="Tags (comma-separated, e.g. Formula, High-Yield)"
                  className={`w-full px-3 py-1.5 rounded-lg border text-xs ${inputBg}`}
                />
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Save Note
                </button>
              </form>

              {/* Upload Note Scans / PDF Attachment */}
              <div className={`pt-3 border-t space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Attach Handwritten Photo Scans or PDF Notes</span>
                </div>
                <input
                  ref={noteAttachmentInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => handleUploadNoteAttachment(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingNoteScan}
                  onClick={() => noteAttachmentInputRef.current?.click()}
                  className={`w-full py-2 rounded-lg border border-dashed text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    isDark ? 'border-slate-700 hover:border-cyan-500 text-slate-200' : 'border-slate-300 hover:border-cyan-500 text-slate-800'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-500" />
                  <span>{uploadingNoteScan ? 'Saving...' : 'Upload PDF or Photos to Project Notes'}</span>
                </button>
              </div>
            </div>

            <div className={`lg:col-span-7 rounded-xl border p-4 space-y-3 ${cardBg}`}>
              <h3 className="text-sm font-bold">Saved Notes &amp; Attached Files</h3>
              {activeProject.notes.length === 0 && (activeProject.noteAttachments?.length || 0) === 0 ? (
                <div className={`py-10 text-center text-xs ${mutedText}`}>No notes or scanned attachments in this project yet.</div>
              ) : (
                <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                  {(activeProject.noteAttachments || []).map((att) => (
                    <div
                      key={att.id}
                      className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${
                        isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate flex items-center gap-1.5">
                          <Paperclip className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                          <span>{att.title}</span>
                        </div>
                        <div className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
                          {att.kind === 'pdf' ? 'PDF Note' : 'Photo Set'} · {att.pages.length} page{att.pages.length > 1 ? 's' : ''} · {formatBytes(att.pages.reduce((s, p) => s + p.sizeBytes, 0))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => setViewingAttachment(att)}
                          className="px-2.5 py-1 rounded bg-cyan-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          View
                        </button>
                        <button
                          onClick={() => handleDeleteNoteAttachment(att)}
                          className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}

                  {activeProject.notes
                    .slice()
                    .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)))
                    .map((note) => (
                      <div
                        key={note.id}
                        className={`rounded-lg border p-3.5 space-y-1.5 ${
                          isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            {note.isPinned && <Pin className="w-3 h-3 text-amber-500" />}
                            <span>{note.title}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() =>
                                patchProject({
                                  notes: activeProject.notes.map((n) =>
                                    n.id === note.id ? { ...n, isPinned: !n.isPinned } : n
                                  ),
                                })
                              }
                              className={`p-1 cursor-pointer ${note.isPinned ? 'text-amber-500' : mutedText}`}
                              title="Pin note"
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() =>
                                patchProject({
                                  notes: activeProject.notes.filter((n) => n.id !== note.id),
                                })
                              }
                              className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                              title="Delete note"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className={`text-xs whitespace-pre-wrap leading-relaxed ${mutedText}`}>{note.content}</p>
                        {note.tags.length > 0 && (
                          <div className={`text-[11px] font-mono ${mutedText}`}>{note.tags.join(' · ')}</div>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: External Study Resources */}
        {detailTab === 'resources' && (
          <div className={`rounded-xl border p-5 space-y-4 ${cardBg}`}>
            <form onSubmit={handleAddResource} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                placeholder="Resource title (e.g. NCERT Exemplar Solutions)"
                className={`sm:col-span-4 px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              />
              <input
                type="text"
                value={resUrl}
                onChange={(e) => setResUrl(e.target.value)}
                placeholder="URL (https://...)"
                className={`sm:col-span-4 px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              />
              <select
                value={resType}
                onChange={(e) => setResType(e.target.value as StudifyProjectResource['type'])}
                className={`sm:col-span-2 px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
              >
                <option value="link">Web Link</option>
                <option value="video">Lecture / Video</option>
                <option value="doc">Documentation</option>
                <option value="book">Reference Book</option>
              </select>
              <button
                type="submit"
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
              >
                Save Link
              </button>
              <input
                type="text"
                value={resNotes}
                onChange={(e) => setResNotes(e.target.value)}
                placeholder="Optional note (e.g. Watch from 14:20 for derivation steps)"
                className={`sm:col-span-12 px-3 py-1.5 rounded-lg border text-xs ${inputBg}`}
              />
            </form>

            {activeProject.resources.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedText}`}>No external study links or books saved in this project yet.</div>
            ) : (
              <div className="space-y-2">
                {activeProject.resources.map((res) => (
                  <div
                    key={res.id}
                    className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${
                      isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span className="truncate">{res.title}</span>
                        <span className={`text-[10px] font-mono uppercase ${mutedText}`}>[{res.type}]</span>
                      </div>
                      <div className={`text-[11px] truncate ${mutedText}`}>{res.url}</div>
                      {res.notes && <div className={`text-[11px] mt-0.5 ${mutedText}`}>{res.notes}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={res.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open</span>
                      </a>
                      <button
                        onClick={() =>
                          patchProject({
                            resources: activeProject.resources.filter((r) => r.id !== res.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Note Attachment Viewer Modal */}
        {viewingAttachment && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className={`w-full max-w-4xl max-h-[90vh] rounded-xl border flex flex-col overflow-hidden ${cardBg}`}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="text-sm font-bold truncate">{viewingAttachment.title}</div>
                <button onClick={() => setViewingAttachment(null)} className="p-1 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-auto p-4 space-y-4">
                {attachmentUrls.map((att, idx) =>
                  att.mimeType === 'application/pdf' || att.fileName.toLowerCase().endsWith('.pdf') ? (
                    <iframe
                      key={idx}
                      title={att.fileName}
                      src={att.url}
                      className="w-full h-[540px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                    />
                  ) : (
                    <img
                      key={idx}
                      src={att.url}
                      alt={att.fileName}
                      className="max-w-full mx-auto rounded-lg border border-slate-200 dark:border-slate-800"
                    />
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // Main Workspace: Projects Overview + Quick-Capture Scratchpad
  // ============================================================================
  const filteredProjects = projects.filter((p) =>
    statusFilter === 'all' ? true : p.status === statusFilter
  );
  const filteredCaptures = quickCaptures.filter((c) =>
    captureFilter === 'all' ? true : c.type === captureFilter
  );

  return (
    <div className="space-y-5">
      {/* Resume Recent Project Banner */}
      {resumeProject && (
        <div
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark ? 'bg-indigo-950/30 border-indigo-500/40' : 'bg-indigo-50/80 border-indigo-200'
          }`}
        >
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-500">
              Recently Accessed Study Project
            </div>
            <div className="text-sm font-bold">{resumeProject.title}</div>
            <div className={`text-xs ${mutedText} tabular-nums`}>
              {resumeProject.subject} · {resumeProject.tasks.filter((t) => t.completed).length}/{resumeProject.tasks.length} tasks done · {resumeProject.paperIds.length} papers linked
            </div>
          </div>
          <button
            onClick={() => onSelectProject(resumeProject.id)}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Resume Project</span>
          </button>
        </div>
      )}

      {/* Workspace Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setWorkspaceSection('projects')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              workspaceSection === 'projects'
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : isDark
                ? 'border-slate-700 text-slate-300'
                : 'border-slate-300 text-slate-700'
            }`}
          >
            Study Projects ({projects.length})
          </button>
          <button
            onClick={() => setWorkspaceSection('captures')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              workspaceSection === 'captures'
                ? 'bg-amber-600 border-amber-600 text-white'
                : isDark
                ? 'border-slate-700 text-slate-300'
                : 'border-slate-300 text-slate-700'
            }`}
          >
            Quick Capture Scratchpad ({quickCaptures.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onOpenQuickCaptureModal()}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>Quick Capture</span>
          </button>
          <button
            onClick={() => setIsCreateOpen(true)}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Study Project</span>
          </button>
        </div>
      </div>

      {workspaceSection === 'projects' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {(['all', 'active', 'completed'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                  statusFilter === st
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : mutedText
                }`}
              >
                {st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>

          {filteredProjects.length === 0 ? (
            <div className={`rounded-xl border p-10 text-center space-y-3 ${cardBg}`}>
              <FolderKanban className="w-8 h-8 mx-auto text-emerald-500" />
              <div className="text-sm font-bold">No Study Projects Here Yet</div>
              <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
                Organize exam prep by subject or target exam. Each project holds milestones, linked previous-year question papers, handwritten note scans, and study links.
              </p>
              <button
                onClick={() => setIsCreateOpen(true)}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                Create Your First Study Project
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredProjects.map((proj) => {
                const done = proj.tasks.filter((t) => t.completed).length;
                const total = proj.tasks.length;
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                return (
                  <div
                    key={proj.id}
                    className={`rounded-xl border overflow-hidden flex flex-col justify-between transition-colors ${cardBg} hover:border-emerald-400`}
                  >
                    <div>
                      <div className={`h-1.5 w-full ${COLOR_BAR_CLASS[proj.color] || 'bg-indigo-500'}`} />
                      <div className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
                            {proj.subject} · {proj.examBoard}
                          </div>
                          <button
                            onClick={() => onDeleteProject(proj.id)}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Delete project"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <h3
                          onClick={() => onSelectProject(proj.id)}
                          className="text-sm font-bold cursor-pointer hover:text-emerald-500"
                        >
                          {proj.title}
                        </h3>
                        {proj.description && (
                          <p className={`text-xs line-clamp-2 ${mutedText}`}>{proj.description}</p>
                        )}
                        <div className={`text-[11px] font-mono tabular-nums pt-1 ${mutedText}`}>
                          {proj.paperIds.length} papers · {proj.notes.length} notes · {proj.resources.length} resources
                        </div>
                        <div className="pt-1">
                          <div className={`flex justify-between text-[11px] font-mono tabular-nums mb-1 ${mutedText}`}>
                            <span>Milestones</span>
                            <span>{done}/{total} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className={`px-4 py-2.5 border-t flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                      <span className={`text-[11px] font-semibold uppercase ${proj.status === 'completed' ? 'text-emerald-500' : mutedText}`}>
                        {proj.status}
                      </span>
                      <button
                        onClick={() => onSelectProject(proj.id)}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        Open Project
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Quick Capture Scratchpad */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'thought', 'formula', 'doubt', 'resource'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setCaptureFilter(t)}
                className={`px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                  captureFilter === t
                    ? 'bg-amber-600 text-white border-amber-600'
                    : isDark
                    ? 'border-slate-700 text-slate-300'
                    : 'border-slate-300 text-slate-700'
                }`}
              >
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>

          {filteredCaptures.length === 0 ? (
            <div className={`rounded-xl border p-10 text-center space-y-2 ${cardBg}`}>
              <p className="text-sm font-semibold">No quick captures yet.</p>
              <p className={`text-xs ${mutedText}`}>Use Quick Capture anytime to jot down a formula, doubt, or idea without leaving your current view.</p>
              <button
                onClick={() => onOpenQuickCaptureModal()}
                className="mt-2 px-4 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
              >
                Add Quick Capture
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredCaptures.map((cap) => {
                const proj = projects.find((p) => p.id === cap.projectId);
                return (
                  <div key={cap.id} className={`rounded-xl border p-4 space-y-2 ${cardBg}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-bold uppercase text-amber-500">
                        {cap.type}{proj ? ` · ${proj.title}` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onToggleCaptureResolved(cap.id)}
                          className={`text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                            cap.isResolved ? 'text-emerald-500' : mutedText
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{cap.isResolved ? 'Resolved' : 'Mark Resolved'}</span>
                        </button>
                        <button
                          onClick={() => onDeleteCapture(cap.id)}
                          className="text-slate-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {cap.title && <div className="text-xs font-bold">{cap.title}</div>}
                    <p className={`text-xs whitespace-pre-wrap ${mutedText} ${cap.isResolved ? 'line-through opacity-60' : ''}`}>
                      {cap.content}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Create Project Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div className={`w-full max-w-lg rounded-xl border p-5 space-y-4 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Create New Study Project</h3>
              <button onClick={() => setIsCreateOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="space-y-3">
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Project Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Class 12 Physics Board Intensive"
                  className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Subject</label>
                  <input
                    list="ws-subjects"
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
                  />
                  <datalist id="ws-subjects">
                    {STUDIFY_SUBJECTS.map((s) => <option key={s} value={s} />)}
                  </datalist>
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Board / Exam</label>
                  <select value={newBoard} onChange={(e) => setNewBoard(e.target.value)} className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}>
                    {STUDIFY_BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Target Exam Name</label>
                  <input
                    type="text"
                    value={newTargetExam}
                    onChange={(e) => setNewTargetExam(e.target.value)}
                    placeholder="e.g. Pre-Board / Final"
                    className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Target Date</label>
                  <input
                    type="date"
                    value={newTargetDate}
                    onChange={(e) => setNewTargetDate(e.target.value)}
                    className={`w-full px-3 py-2 rounded-lg border text-xs font-mono ${inputBg}`}
                  />
                </div>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Description</label>
                <textarea
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Goals, weak chapters, or weekly revision targets..."
                  className={`w-full px-3 py-2 rounded-lg border text-xs resize-none ${inputBg}`}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-semibold ${mutedText}`}>Accent:</span>
                {(['indigo', 'emerald', 'amber', 'cyan', 'rose', 'violet'] as StudifyProjectColor[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    className={`w-5 h-5 rounded-full ${COLOR_BAR_CLASS[c]} ${newColor === c ? 'ring-2 ring-offset-2 ring-indigo-500' : ''} cursor-pointer`}
                  />
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Create Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
