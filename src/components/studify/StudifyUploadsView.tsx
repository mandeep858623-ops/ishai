import React, { useRef, useState } from 'react';
import {
  Upload,
  FolderPlus,
  Folder,
  FileText,
  Image as ImageIcon,
  Eye,
  Download,
  Trash2,
  FolderKanban,
  Sparkles,
  Search,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  StudifyExamBoard,
  StudifyFolder,
  StudifyGradeLevel,
  StudifyPaper,
  StudifyProject,
  saveStudifyBlob,
  deleteStudifyBlob,
} from '../../services/studifyStorage';
import {
  STUDIFY_BOARDS,
  STUDIFY_GRADES,
  STUDIFY_SUBJECTS,
  STUDIFY_YEARS,
} from '../../services/studifyCatalog';
import {
  downloadStudifyPaper,
  formatBytes,
  inspectAndExtractPdfText,
  validateUploadedBytes,
} from '../../services/studifyEngine';

interface StudifyUploadsViewProps {
  isDark: boolean;
  userPapers: StudifyPaper[];
  folders: StudifyFolder[];
  projects: StudifyProject[];
  currentUserId?: string | null;
  onAddUploadedPaper: (paper: StudifyPaper) => void;
  onDeleteUploadedPaper: (paperId: string) => void;
  onMovePaperFolder: (paperId: string, folderId: string | null) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onPreviewPaper: (paper: StudifyPaper) => void;
  onAttachPaperToProject: (paperId: string, projectId: string) => void;
  onSendToPredictor: (paperId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const StudifyUploadsView: React.FC<StudifyUploadsViewProps> = ({
  isDark,
  userPapers,
  folders,
  projects,
  currentUserId,
  onAddUploadedPaper,
  onDeleteUploadedPaper,
  onMovePaperFolder,
  onCreateFolder,
  onDeleteFolder,
  onPreviewPaper,
  onAttachPaperToProject,
  onSendToPredictor,
  onNotify,
}) => {
  const [title, setTitle] = useState('');
  const [resourceKind, setResourceKind] = useState<'uploaded' | 'resource'>('uploaded');
  const [board, setBoard] = useState<StudifyExamBoard>('CBSE');
  const [grade, setGrade] = useState<StudifyGradeLevel>('Class 12');
  const [subject, setSubject] = useState('Mathematics');
  const [year, setYear] = useState(new Date().getFullYear());
  const [totalMarks, setTotalMarks] = useState(80);
  const [tagsInput, setTagsInput] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newFolderName, setNewFolderName] = useState('');
  const [activeFolderFilter, setActiveFolderFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [assignProjectMap, setAssignProjectMap] = useState<Record<string, string>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);

  const cardBg = isDark ? 'bg-slate-900/80 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  const handleFilesChosen = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    setSelectedFiles(list);
    setErrorMsg(null);
    if (!title.trim() && list[0]) {
      setTitle(list[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      setErrorMsg('Please select a PDF, photo set, or study document file first.');
      return;
    }

    setProcessing(true);
    setErrorMsg(null);

    try {
      const now = new Date().toISOString();
      const firstFile = selectedFiles[0];
      const firstBytes = new Uint8Array(await firstFile.arrayBuffer());
      const firstValidation = await validateUploadedBytes(firstFile.name, firstFile.type, firstBytes);

      if (!firstValidation.ok) {
        setErrorMsg(firstValidation.error || 'Invalid file format.');
        setProcessing(false);
        return;
      }

      const paperId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      // Multi-photo upload bundle
      if (selectedFiles.every((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))) {
        const imageBlobIds: string[] = [];
        let totalSize = 0;

        for (let i = 0; i < selectedFiles.length; i += 1) {
          const f = selectedFiles[i];
          const bytes = new Uint8Array(await f.arrayBuffer());
          const val = await validateUploadedBytes(f.name, f.type, bytes);
          if (!val.ok) throw new Error(val.error || `Invalid image "${f.name}"`);
          const blobId = `${paperId}_img_${i}`;
          await saveStudifyBlob(blobId, bytes, f.type || 'image/jpeg', f.name, currentUserId);
          imageBlobIds.push(blobId);
          totalSize += bytes.length;
        }

        const newPaper: StudifyPaper = {
          id: paperId,
          title: title.trim() || firstFile.name,
          examBoard: board,
          grade,
          subject: subject.trim() || 'General',
          year,
          totalMarks,
          timeAllowedMinutes: 180,
          description: `Uploaded ${imageBlobIds.length}-page photo paper (${firstFile.name}).`,
          sourceType: resourceKind,
          fileName: firstFile.name,
          fileSizeBytes: totalSize,
          mimeType: firstFile.type || 'image/jpeg',
          pageCount: imageBlobIds.length,
          folderId: folderId || null,
          imageBlobIds,
          tags: parsedTags.length ? parsedTags : [subject, board],
          sections: [],
          createdAt: now,
          updatedAt: now,
        };
        onAddUploadedPaper(newPaper);
        onNotify('success', `Uploaded "${newPaper.title}" (${imageBlobIds.length} page image${imageBlobIds.length > 1 ? 's' : ''}).`);
      } else {
        // Single PDF or document upload (handles multiple PDFs individually if selected)
        let uploadedCount = 0;
        for (let i = 0; i < selectedFiles.length; i += 1) {
          const f = selectedFiles[i];
          const bytes = i === 0 ? firstBytes : new Uint8Array(await f.arrayBuffer());
          const val = await validateUploadedBytes(f.name, f.type, bytes);
          if (!val.ok) throw new Error(val.error || `Invalid file "${f.name}"`);

          const docId = i === 0 ? paperId : `${paperId}_${i}`;
          const blobId = `${docId}_bin`;
          let pageCount = 1;
          let extractedText = '';

          if (val.kind === 'pdf') {
            try {
              const inspected = await inspectAndExtractPdfText(bytes, 30);
              pageCount = inspected.pageCount;
              extractedText = inspected.extractedText;
            } catch {
              pageCount = 1;
            }
          } else if (val.kind === 'text') {
            extractedText = new TextDecoder('utf-8', { fatal: false }).decode(bytes).slice(0, 15000);
          }

          await saveStudifyBlob(blobId, bytes, f.type || 'application/pdf', f.name, currentUserId);

          const docTitle =
            selectedFiles.length === 1 && title.trim()
              ? title.trim()
              : f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

          const newPaper: StudifyPaper = {
            id: docId,
            title: docTitle,
            examBoard: board,
            grade,
            subject: subject.trim() || 'General',
            year,
            totalMarks,
            timeAllowedMinutes: 180,
            description:
              val.kind === 'pdf'
                ? `Uploaded PDF document (${pageCount} page${pageCount === 1 ? '' : 's'}) stored privately in your Studify workspace.`
                : `Uploaded study resource (${f.name}).`,
            sourceType: resourceKind,
            fileName: f.name,
            fileSizeBytes: bytes.length,
            mimeType: f.type || (val.kind === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
            pageCount,
            folderId: folderId || null,
            blobId,
            extractedText,
            tags: parsedTags.length ? parsedTags : [subject, board],
            sections: [],
            createdAt: now,
            updatedAt: now,
          };
          onAddUploadedPaper(newPaper);
          uploadedCount += 1;
        }
        onNotify('success', `Uploaded ${uploadedCount} file${uploadedCount > 1 ? 's' : ''} privately to Studify.`);
      }

      setSelectedFiles([]);
      setTitle('');
      setTagsInput('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process uploaded file.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDelete = async (paper: StudifyPaper) => {
    if (paper.blobId) {
      await deleteStudifyBlob(paper.blobId, currentUserId).catch(() => {});
    }
    if (paper.imageBlobIds) {
      await Promise.all(
        paper.imageBlobIds.map((bid) => deleteStudifyBlob(bid, currentUserId).catch(() => {}))
      );
    }
    onDeleteUploadedPaper(paper.id);
    onNotify('info', `Removed "${paper.title}"`);
  };

  const filteredUploads = userPapers.filter((p) => {
    if (activeFolderFilter === 'unfiled' && p.folderId !== null) return false;
    if (activeFolderFilter !== 'all' && activeFolderFilter !== 'unfiled' && p.folderId !== activeFolderFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${p.title} ${p.subject} ${p.examBoard} ${p.fileName} ${p.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Upload Form */}
        <div className={`xl:col-span-5 rounded-xl border p-5 space-y-4 ${cardBg}`}>
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Upload className="w-4 h-4 text-cyan-500" />
              <span>Upload Question Paper or Study Document</span>
            </h2>
            <p className={`text-xs mt-1 ${mutedText}`}>
              Upload real PDFs, multi-page paper photos, or study documents. Text from PDFs is extracted automatically for search and Exam Predictor analysis.
            </p>
          </div>

          <form onSubmit={handleUploadSubmit} className="space-y-3.5">
            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilesChosen(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-cyan-500 bg-cyan-500/10'
                  : isDark
                  ? 'border-slate-700 hover:border-cyan-500/60 bg-slate-950/60'
                  : 'border-slate-300 hover:border-cyan-500 bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.docx,.pptx"
                onChange={(e) => handleFilesChosen(e.target.files)}
                className="hidden"
              />
              <Upload className="w-6 h-6 mx-auto text-cyan-500 mb-2" />
              {selectedFiles.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    {selectedFiles.length} file{selectedFiles.length > 1 ? 's' : ''} ready to upload
                  </div>
                  <div className={`text-[11px] truncate ${mutedText}`}>
                    {selectedFiles.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ')}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-xs font-semibold">Drag &amp; drop PDF, photos, or study docs here</div>
                  <div className={`text-[11px] mt-1 ${mutedText}`}>Or click to browse files · Multi-image sets bundled automatically</div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Document Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. CBSE Class 12 Physics Pre-Board 2024"
                className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Category</label>
                <select
                  value={resourceKind}
                  onChange={(e) => setResourceKind(e.target.value as 'uploaded' | 'resource')}
                  className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
                >
                  <option value="uploaded">Question Paper (PYQ)</option>
                  <option value="resource">Study Notes / Document</option>
                </select>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Folder</label>
                <select
                  value={folderId}
                  onChange={(e) => setFolderId(e.target.value)}
                  className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
                >
                  <option value="">Unfiled</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Board / Exam</label>
                <select value={board} onChange={(e) => setBoard(e.target.value as StudifyExamBoard)} className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}>
                  {STUDIFY_BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Class / Grade</label>
                <select value={grade} onChange={(e) => setGrade(e.target.value as StudifyGradeLevel)} className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}>
                  {STUDIFY_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Subject</label>
                <input
                  list="studify-subjects-list"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
                />
                <datalist id="studify-subjects-list">
                  {STUDIFY_SUBJECTS.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Year</label>
                  <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={`w-full px-2 py-2 rounded-lg border text-xs font-mono ${inputBg}`}>
                    {STUDIFY_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
                <div>
                  <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Marks</label>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    value={totalMarks}
                    onChange={(e) => setTotalMarks(Number(e.target.value) || 80)}
                    className={`w-full px-2 py-2 rounded-lg border text-xs font-mono ${inputBg}`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Chapter / Topic Tags (comma-separated)</label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="e.g. Calculus, Derivatives, Matrices"
                className={`w-full px-3 py-2 rounded-lg border text-xs ${inputBg}`}
              />
            </div>

            <button
              type="submit"
              disabled={processing}
              className="w-full py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{processing ? 'Inspecting & Saving...' : 'Save to Studify Workspace'}</span>
            </button>
          </form>
        </div>

        {/* Folder Organization + Personal Resource Manager */}
        <div className={`xl:col-span-7 rounded-xl border p-5 space-y-4 ${cardBg}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Personal Uploads &amp; Study Resource Folders</h2>
              <p className={`text-xs ${mutedText} tabular-nums`}>
                {userPapers.length} private file{userPapers.length === 1 ? '' : 's'} · {folders.length} folder{folders.length === 1 ? '' : 's'}
              </p>
            </div>

            {/* New folder creation */}
            <div className="flex gap-2">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name..."
                className={`px-3 py-1.5 rounded-lg border text-xs w-40 ${inputBg}`}
              />
              <button
                type="button"
                onClick={() => {
                  if (newFolderName.trim()) {
                    onCreateFolder(newFolderName.trim());
                    setNewFolderName('');
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Create</span>
              </button>
            </div>
          </div>

          {/* Folder Filter Strip + Search */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveFolderFilter('all')}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                activeFolderFilter === 'all'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : isDark
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-300 text-slate-700'
              }`}
            >
              All ({userPapers.length})
            </button>
            <button
              onClick={() => setActiveFolderFilter('unfiled')}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                activeFolderFilter === 'unfiled'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : isDark
                  ? 'border-slate-700 text-slate-300'
                  : 'border-slate-300 text-slate-700'
              }`}
            >
              Unfiled
            </button>
            {folders.map((folder) => (
              <div
                key={folder.id}
                className={`inline-flex items-center rounded-lg border text-xs ${
                  activeFolderFilter === folder.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : isDark
                    ? 'border-slate-700 text-slate-300'
                    : 'border-slate-300 text-slate-700'
                }`}
              >
                <button
                  onClick={() => setActiveFolderFilter(folder.id)}
                  className="px-2.5 py-1 flex items-center gap-1 cursor-pointer"
                >
                  <Folder className="w-3 h-3" />
                  <span>{folder.name}</span>
                </button>
                <button
                  onClick={() => {
                    if (activeFolderFilter === folder.id) setActiveFolderFilter('all');
                    onDeleteFolder(folder.id);
                  }}
                  className="pr-2 pl-0.5 hover:text-red-400 cursor-pointer"
                  title="Delete folder"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="relative">
            <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your uploaded papers and personal study documents..."
              className={`w-full pl-9 pr-3 py-2 rounded-lg border text-xs ${inputBg}`}
            />
          </div>

          {/* Resource List */}
          {filteredUploads.length === 0 ? (
            <div className={`py-12 text-center text-xs ${mutedText} border rounded-xl border-dashed ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              No uploaded files in this view yet. Upload a PDF or photo paper on the left to preview, download, organize, and analyze it.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {filteredUploads.map((item) => {
                const targetProjId = assignProjectMap[item.id] || projects[0]?.id || '';
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/70 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {item.imageBlobIds?.length ? (
                          <ImageIcon className="w-4 h-4 text-cyan-500 mt-0.5 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{item.title}</div>
                          <div className={`text-[11px] mt-0.5 font-mono tabular-nums ${mutedText}`}>
                            {item.sourceType === 'resource' ? 'Study Doc' : 'Question Paper'} · {item.examBoard} · {item.subject} · {item.pageCount}p · {formatBytes(item.fileSizeBytes)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => onPreviewPaper(item)}
                          className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-indigo-600 hover:text-white cursor-pointer"
                          title="Preview"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => downloadStudifyPaper(item, currentUserId)}
                          className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-emerald-600 hover:text-white cursor-pointer"
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(item)}
                          className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-red-600 hover:text-white cursor-pointer"
                          title="Delete upload"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={item.folderId || ''}
                        onChange={(e) => onMovePaperFolder(item.id, e.target.value || null)}
                        className={`px-2 py-1 rounded border text-[11px] ${inputBg}`}
                      >
                        <option value="">Folder: Unfiled</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>Folder: {f.name}</option>
                        ))}
                      </select>

                      {projects.length > 0 && (
                        <div className="flex items-center gap-1">
                          <select
                            value={targetProjId}
                            onChange={(e) => setAssignProjectMap((m) => ({ ...m, [item.id]: e.target.value }))}
                            className={`px-2 py-1 rounded border text-[11px] ${inputBg}`}
                          >
                            {projects.map((proj) => (
                              <option key={proj.id} value={proj.id}>{proj.title}</option>
                            ))}
                          </select>
                          <button
                            onClick={() => {
                              if (targetProjId) onAttachPaperToProject(item.id, targetProjId);
                            }}
                            className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <FolderKanban className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      )}

                      <button
                        onClick={() => onSendToPredictor(item.id)}
                        className="px-2 py-1 rounded border border-violet-500/40 text-violet-500 text-[11px] font-semibold flex items-center gap-1 cursor-pointer ml-auto"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Use in Predictor</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
