import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Bookmark,
  Download,
  Eye,
  FolderPlus,
  X,
  FileText,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Star,
  Check,
  Filter,
  Sparkles,
} from 'lucide-react';
import {
  StudifyPaper,
  StudifyProject,
  loadStudifyBlob,
} from '../../services/studifyStorage';
import {
  STUDIFY_BOARDS,
  STUDIFY_GRADES,
  STUDIFY_SUBJECTS,
  STUDIFY_YEARS,
} from '../../services/studifyCatalog';
import { downloadStudifyPaper, formatBytes } from '../../services/studifyEngine';

interface StudifyLibraryViewProps {
  isDark: boolean;
  allPapers: StudifyPaper[];
  bookmarks: string[];
  projects: StudifyProject[];
  initialSearch?: string;
  selectedPaper: StudifyPaper | null;
  currentUserId?: string | null;
  onSelectPaper: (paper: StudifyPaper | null) => void;
  onToggleBookmark: (paperId: string) => void;
  onAttachPaperToProject: (paperId: string, projectId: string) => void;
  onUpdatePaperNote: (paperId: string, rating: number, notes: string) => void;
  onSendToPredictor: (paperId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const StudifyLibraryView: React.FC<StudifyLibraryViewProps> = ({
  isDark,
  allPapers,
  bookmarks,
  projects,
  initialSearch = '',
  selectedPaper,
  currentUserId,
  onSelectPaper,
  onToggleBookmark,
  onAttachPaperToProject,
  onUpdatePaperNote,
  onSendToPredictor,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [boardFilter, setBoardFilter] = useState('all');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'reference' | 'uploaded'>('all');
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'marks' | 'title'>('newest');

  // Preview states for selectedPaper
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageGalleryUrls, setImageGalleryUrls] = useState<string[]>([]);
  const [imagePageIdx, setImagePageIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [loadingBlob, setLoadingBlob] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [attachProjectId, setAttachProjectId] = useState<string>('');
  const [personalNoteDraft, setPersonalNoteDraft] = useState('');
  const [personalRatingDraft, setPersonalRatingDraft] = useState(0);

  useEffect(() => {
    if (initialSearch) setSearchQuery(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    if (!selectedPaper) {
      setPreviewUrl(null);
      setImageGalleryUrls([]);
      return;
    }
    setPersonalNoteDraft(selectedPaper.personalNotes || '');
    setPersonalRatingDraft(selectedPaper.personalRating || 0);
    setAttachProjectId(projects[0]?.id || '');
    setImagePageIdx(0);
    setZoom(100);

    let revokedUrls: string[] = [];
    let cancelled = false;

    (async () => {
      setLoadingBlob(true);
      setPreviewUrl(null);
      setImageGalleryUrls([]);

      try {
        if (selectedPaper.blobId) {
          const loaded = await loadStudifyBlob(selectedPaper.blobId, currentUserId);
          if (!cancelled && loaded) {
            const url = URL.createObjectURL(
              new Blob([loaded.bytes.slice(0).buffer], { type: loaded.mimeType || 'application/pdf' })
            );
            revokedUrls.push(url);
            setPreviewUrl(url);
          }
        } else if (selectedPaper.imageBlobIds && selectedPaper.imageBlobIds.length > 0) {
          const blobs = await Promise.all(
            selectedPaper.imageBlobIds.map((id) => loadStudifyBlob(id, currentUserId))
          );
          if (!cancelled) {
            const urls = blobs
              .filter((b): b is NonNullable<typeof b> => b !== null)
              .map((b) => {
                const u = URL.createObjectURL(new Blob([b.bytes.slice(0).buffer], { type: b.mimeType || 'image/jpeg' }));
                revokedUrls.push(u);
                return u;
              });
            setImageGalleryUrls(urls);
          }
        }
      } catch {
        // Structured sections still available
      } finally {
        if (!cancelled) setLoadingBlob(false);
      }
    })();

    return () => {
      cancelled = true;
      revokedUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [selectedPaper, currentUserId, projects]);

  const dynamicSubjects = useMemo(() => {
    const set = new Set(STUDIFY_SUBJECTS);
    allPapers.forEach((p) => {
      if (p.subject) set.add(p.subject);
    });
    return Array.from(set).sort();
  }, [allPapers]);

  const filteredPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPapers
      .filter((p) => {
        if (boardFilter !== 'all' && p.examBoard !== boardFilter) return false;
        if (gradeFilter !== 'all' && p.grade !== gradeFilter) return false;
        if (subjectFilter !== 'all' && p.subject.toLowerCase() !== subjectFilter.toLowerCase()) return false;
        if (yearFilter !== 'all' && String(p.year) !== yearFilter) return false;
        if (sourceFilter === 'reference' && p.sourceType !== 'reference') return false;
        if (sourceFilter === 'uploaded' && p.sourceType === 'reference') return false;
        if (bookmarkedOnly && !bookmarks.includes(p.id)) return false;
        if (q) {
          const hay = [
            p.title,
            p.subject,
            p.examBoard,
            p.grade,
            String(p.year),
            p.chapter || '',
            p.description,
            ...(p.tags || []),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'newest') return b.year - a.year;
        if (sortBy === 'oldest') return a.year - b.year;
        if (sortBy === 'marks') return b.totalMarks - a.totalMarks;
        return a.title.localeCompare(b.title);
      });
  }, [allPapers, searchQuery, boardFilter, gradeFilter, subjectFilter, yearFilter, sourceFilter, bookmarkedOnly, bookmarks, sortBy]);

  const handleDownload = async (paper: StudifyPaper) => {
    setDownloadingId(paper.id);
    try {
      const res = await downloadStudifyPaper(paper, currentUserId);
      onNotify('success', `Downloaded "${res.fileName}"`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to download paper.');
    } finally {
      setDownloadingId(null);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setBoardFilter('all');
    setGradeFilter('all');
    setSubjectFilter('all');
    setYearFilter('all');
    setSourceFilter('all');
    setBookmarkedOnly(false);
  };

  const cardBg = isDark ? 'bg-slate-900/80 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  // ============================================================================
  // Paper Details + PDF / Image / Structured Preview View
  // ============================================================================
  if (selectedPaper) {
    const isBookmarked = bookmarks.includes(selectedPaper.id);
    const isPdfBlob =
      Boolean(previewUrl) &&
      (selectedPaper.mimeType === 'application/pdf' || selectedPaper.fileName.toLowerCase().endsWith('.pdf'));

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => onSelectPaper(null)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-100 text-slate-800'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back to Question Paper Library</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onToggleBookmark(selectedPaper.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isBookmarked
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-500'
                  : isDark
                  ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-amber-500' : ''}`} />
              <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
            </button>

            <button
              onClick={() => onSendToPredictor(selectedPaper.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                isDark
                  ? 'border-violet-500/40 bg-violet-950/40 text-violet-300 hover:bg-violet-900/50'
                  : 'border-violet-300 bg-violet-50 text-violet-700 hover:bg-violet-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Analyze in Exam Predictor</span>
            </button>

            <button
              onClick={() => handleDownload(selectedPaper)}
              disabled={downloadingId === selectedPaper.id}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingId === selectedPaper.id ? 'Preparing...' : 'Download Paper'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left Column: Paper Details, Attach to Project, Personal Notes */}
          <div className="xl:col-span-4 space-y-4">
            <div className={`rounded-xl border p-4 sm:p-5 space-y-3 ${cardBg}`}>
              <div className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
                {selectedPaper.sourceType === 'reference' ? 'Reference PYQ' : 'Personal Upload'} · {selectedPaper.examBoard}
              </div>
              <h2 className="text-base sm:text-lg font-bold leading-snug">{selectedPaper.title}</h2>
              <p className={`text-xs leading-relaxed ${mutedText}`}>{selectedPaper.description}</p>

              <div className={`grid grid-cols-2 gap-2.5 pt-2 border-t text-xs ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                <div>
                  <span className={mutedText}>Class / Level</span>
                  <div className="font-semibold mt-0.5">{selectedPaper.grade}</div>
                </div>
                <div>
                  <span className={mutedText}>Subject</span>
                  <div className="font-semibold mt-0.5">{selectedPaper.subject}</div>
                </div>
                <div>
                  <span className={mutedText}>Year</span>
                  <div className="font-semibold font-mono tabular-nums mt-0.5">{selectedPaper.year}</div>
                </div>
                <div>
                  <span className={mutedText}>Marks / Duration</span>
                  <div className="font-semibold font-mono tabular-nums mt-0.5">
                    {selectedPaper.totalMarks}M · {selectedPaper.timeAllowedMinutes}m
                  </div>
                </div>
                <div>
                  <span className={mutedText}>Pages</span>
                  <div className="font-semibold font-mono tabular-nums mt-0.5">{selectedPaper.pageCount}</div>
                </div>
                <div>
                  <span className={mutedText}>Format / Size</span>
                  <div className="font-semibold font-mono tabular-nums mt-0.5">{formatBytes(selectedPaper.fileSizeBytes)}</div>
                </div>
              </div>

              {selectedPaper.tags.length > 0 && (
                <div className={`pt-2 border-t text-xs ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                  <span className={mutedText}>Topics: </span>
                  <span className="font-medium">{selectedPaper.tags.join(' · ')}</span>
                </div>
              )}
            </div>

            {/* Attach to Study Project */}
            <div className={`rounded-xl border p-4 space-y-2.5 ${cardBg}`}>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <FolderPlus className="w-4 h-4 text-emerald-500" />
                <span>Link to Study Project</span>
              </div>
              {projects.length === 0 ? (
                <p className={`text-xs ${mutedText}`}>
                  Create a study project in Student Workspace to link papers directly to your study plan.
                </p>
              ) : (
                <div className="flex gap-2">
                  <select
                    value={attachProjectId}
                    onChange={(e) => setAttachProjectId(e.target.value)}
                    className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs ${inputBg}`}
                  >
                    {projects.map((proj) => (
                      <option key={proj.id} value={proj.id}>
                        {proj.title} {proj.paperIds.includes(selectedPaper.id) ? '(Linked)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      if (attachProjectId) onAttachPaperToProject(selectedPaper.id, attachProjectId);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    Attach
                  </button>
                </div>
              )}
            </div>

            {/* Personal Study Note & Rating */}
            <div className={`rounded-xl border p-4 space-y-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Personal Difficulty Rating &amp; Notes</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPersonalRatingDraft(s)}
                      className="cursor-pointer"
                      aria-label={`Rate ${s} stars`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          s <= personalRatingDraft ? 'text-amber-500 fill-amber-500' : mutedText
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                value={personalNoteDraft}
                onChange={(e) => setPersonalNoteDraft(e.target.value)}
                placeholder="Record mistakes, key formulas, or score targets for this paper..."
                className={`w-full px-3 py-2 rounded-lg border text-xs resize-none ${inputBg}`}
              />
              <button
                type="button"
                onClick={() => onUpdatePaperNote(selectedPaper.id, personalRatingDraft, personalNoteDraft)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>Save Paper Notes</span>
              </button>
            </div>
          </div>

          {/* Right Column: Real PDF / Image / Structured Previewer */}
          <div className={`xl:col-span-8 rounded-xl border overflow-hidden flex flex-col min-h-[540px] ${cardBg}`}>
            <div
              className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
                isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                {imageGalleryUrls.length > 0 ? <ImageIcon className="w-4 h-4 text-cyan-500" /> : <FileText className="w-4 h-4 text-indigo-500" />}
                <span>In-App Paper Preview</span>
              </div>

              <div className="flex items-center gap-2">
                {imageGalleryUrls.length > 1 && (
                  <div className="flex items-center gap-1 text-xs font-mono tabular-nums">
                    <button
                      onClick={() => setImagePageIdx((i) => Math.max(0, i - 1))}
                      disabled={imagePageIdx === 0}
                      className="p-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span>
                      Page {imagePageIdx + 1}/{imageGalleryUrls.length}
                    </span>
                    <button
                      onClick={() => setImagePageIdx((i) => Math.min(imageGalleryUrls.length - 1, i + 1))}
                      disabled={imagePageIdx >= imageGalleryUrls.length - 1}
                      className="p-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 text-xs font-mono tabular-nums">
                  <button
                    onClick={() => setZoom((z) => Math.max(60, z - 15))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                    title="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-11 text-center">{zoom}%</span>
                  <button
                    onClick={() => setZoom((z) => Math.min(180, z + 15))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                    title="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setZoom(100)}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                    title="Reset zoom"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 sm:p-6">
              {loadingBlob ? (
                <div className={`py-16 text-center text-sm ${mutedText}`}>Loading document preview...</div>
              ) : isPdfBlob && previewUrl ? (
                <iframe
                  title={selectedPaper.title}
                  src={previewUrl}
                  className="w-full h-[640px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                />
              ) : imageGalleryUrls.length > 0 ? (
                <div className="flex flex-col items-center">
                  <img
                    src={imageGalleryUrls[imagePageIdx]}
                    alt={`${selectedPaper.title} page ${imagePageIdx + 1}`}
                    style={{ width: `${zoom}%`, maxWidth: '100%' }}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
                  />
                </div>
              ) : selectedPaper.sections && selectedPaper.sections.length > 0 ? (
                <div style={{ fontSize: `${Math.max(12, Math.round((14 * zoom) / 100))}px` }} className="space-y-6 max-w-3xl mx-auto">
                  <div className={`pb-4 border-b text-center ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                    <div className="text-xs font-bold uppercase tracking-widest text-indigo-500">
                      {selectedPaper.examBoard} · {selectedPaper.grade} · {selectedPaper.year}
                    </div>
                    <h3 className="text-lg font-bold mt-1">{selectedPaper.title}</h3>
                    <div className={`text-xs mt-1 font-mono tabular-nums ${mutedText}`}>
                      Maximum Marks: {selectedPaper.totalMarks} · Time Allowed: {selectedPaper.timeAllowedMinutes} Minutes
                    </div>
                  </div>

                  {selectedPaper.sections.map((sec) => (
                    <div key={sec.id} className="space-y-3">
                      <div className={`pb-1.5 border-b flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                        <div>
                          <span className="font-bold">{sec.name}: {sec.title}</span>
                          {sec.instructions && (
                            <p className={`text-xs italic mt-0.5 ${mutedText}`}>{sec.instructions}</p>
                          )}
                        </div>
                        <span className="text-xs font-mono font-semibold tabular-nums">[{sec.totalMarks}M]</span>
                      </div>

                      <div className="space-y-4">
                        {sec.questions.map((q) => (
                          <div
                            key={q.id}
                            className={`p-3.5 rounded-lg border ${
                              isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/70 border-slate-200/80'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="space-y-1.5 flex-1">
                                <div className="leading-relaxed">
                                  <span className="font-bold font-mono mr-2">Q{q.number}.</span>
                                  <span>{q.text}</span>
                                </div>
                                {q.choices && q.choices.length > 0 && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 pl-6 text-[0.92em]">
                                    {q.choices.map((c) => (
                                      <div key={c.key} className={mutedText}>
                                        <span className="font-mono font-semibold mr-1.5">({c.key})</span>
                                        {c.text}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {q.formula && (
                                  <div className="pl-6 pt-1 text-xs font-mono text-indigo-600 dark:text-indigo-400">
                                    Formula reference: {q.formula}
                                  </div>
                                )}
                              </div>
                              <span className="text-xs font-mono font-semibold tabular-nums shrink-0">
                                [{q.marks}M]
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : selectedPaper.extractedText ? (
                <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">
                  {selectedPaper.extractedText}
                </pre>
              ) : (
                <div className={`py-16 text-center text-sm ${mutedText}`}>
                  No inline preview payload available for this resource. Use Download Paper above to open the file locally.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // Library Browse Grid + Filters
  // ============================================================================
  return (
    <div className="space-y-5">
      {/* Search + Quick Toggles */}
      <div className={`rounded-xl border p-4 space-y-3.5 ${cardBg}`}>
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${mutedText}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search question papers by title, topic, chapter, subject, or board..."
              className={`w-full pl-10 pr-8 py-2 rounded-lg border text-sm ${inputBg}`}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${mutedText} hover:text-slate-200 cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setBookmarkedOnly((v) => !v)}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                bookmarkedOnly
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-500'
                  : isDark
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-300 text-slate-700'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${bookmarkedOnly ? 'fill-amber-500' : ''}`} />
              <span>Bookmarked ({bookmarks.length})</span>
            </button>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className={`px-3 py-2 rounded-lg border text-xs font-medium ${inputBg}`}
            >
              <option value="newest">Sort: Year (Newest)</option>
              <option value="oldest">Sort: Year (Oldest)</option>
              <option value="marks">Sort: Max Marks</option>
              <option value="title">Sort: Title (A–Z)</option>
            </select>
          </div>
        </div>

        {/* Faceted Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-center">
          <select value={boardFilter} onChange={(e) => setBoardFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-lg border text-xs ${inputBg}`}>
            <option value="all">All Boards / Exams</option>
            {STUDIFY_BOARDS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-lg border text-xs ${inputBg}`}>
            <option value="all">All Classes / Levels</option>
            {STUDIFY_GRADES.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          <select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-lg border text-xs ${inputBg}`}>
            <option value="all">All Subjects</option>
            {dynamicSubjects.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono ${inputBg}`}>
            <option value="all">All Years</option>
            {STUDIFY_YEARS.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>

          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)} className={`px-2.5 py-1.5 rounded-lg border text-xs ${inputBg}`}>
            <option value="all">All Sources</option>
            <option value="reference">Reference PYQs</option>
            <option value="uploaded">Your Uploads</option>
          </select>

          <button
            onClick={resetFilters}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer ${
              isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Filter className="w-3 h-3" />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs">
        <span className={mutedText}>
          Showing <strong className={isDark ? 'text-slate-100' : 'text-slate-900'} style={{ fontVariantNumeric: 'tabular-nums' }}>{filteredPapers.length}</strong> question paper{filteredPapers.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Results Grid */}
      {filteredPapers.length === 0 ? (
        <div className={`rounded-xl border p-10 text-center space-y-2 ${cardBg}`}>
          <p className="text-sm font-semibold">No question papers match your active filters.</p>
          <p className={`text-xs ${mutedText}`}>Try clearing filters or upload your own PDF/photo question papers in Upload &amp; Resources.</p>
          <button
            onClick={resetFilters}
            className="mt-2 px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
          >
            Show All Papers
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredPapers.map((paper) => {
            const isBookmarked = bookmarks.includes(paper.id);
            return (
              <div
                key={paper.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3.5 transition-colors ${cardBg} hover:border-indigo-400`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className={`text-[11px] font-semibold uppercase tracking-wider ${
                      paper.sourceType === 'reference' ? 'text-indigo-500' : 'text-emerald-500'
                    }`}>
                      {paper.sourceType === 'reference' ? 'Reference PYQ' : 'Uploaded Paper'} · {paper.examBoard}
                    </div>
                    <button
                      onClick={() => onToggleBookmark(paper.id)}
                      className="p-1 rounded hover:bg-slate-200/50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      title={isBookmarked ? 'Remove bookmark' : 'Bookmark paper'}
                    >
                      <Bookmark
                        className={`w-4 h-4 ${isBookmarked ? 'text-amber-500 fill-amber-500' : mutedText}`}
                      />
                    </button>
                  </div>

                  <h3
                    onClick={() => onSelectPaper(paper)}
                    className="text-sm font-bold leading-snug cursor-pointer hover:text-indigo-500 transition-colors"
                  >
                    {paper.title}
                  </h3>

                  <div className={`text-xs font-mono tabular-nums ${mutedText}`}>
                    {paper.grade} · {paper.subject} · {paper.year} · {paper.totalMarks}M
                  </div>

                  <p className={`text-xs line-clamp-2 ${mutedText}`}>{paper.description}</p>

                  {paper.tags.length > 0 && (
                    <div className={`text-[11px] truncate ${mutedText}`}>
                      {paper.tags.slice(0, 4).join(' · ')}
                    </div>
                  )}
                </div>

                <div className={`pt-3 border-t flex items-center justify-between gap-2 ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                  <button
                    onClick={() => onSelectPaper(paper)}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview Paper</span>
                  </button>

                  <button
                    onClick={() => handleDownload(paper)}
                    disabled={downloadingId === paper.id}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 ${
                      isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-50 text-slate-800'
                    }`}
                    title="Download Question Paper"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingId === paper.id ? '...' : 'Download'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
