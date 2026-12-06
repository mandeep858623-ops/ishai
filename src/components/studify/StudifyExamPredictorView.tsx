import React, { useMemo, useRef, useState } from 'react';
import {
  TrendingUp,
  Upload,
  CheckSquare,
  Square,
  Download,
  AlertTriangle,
  Sparkles,
  History,
  Trash2,
  FileText,
  ChevronRight,
} from 'lucide-react';
import {
  StudifyExamBoard,
  StudifyGradeLevel,
  StudifyPaper,
  StudifyPredictorRun,
} from '../../services/studifyStorage';
import {
  STUDIFY_BOARDS,
  STUDIFY_GRADES,
  STUDIFY_SUBJECTS,
  STUDIFY_YEARS,
} from '../../services/studifyCatalog';
import {
  PREDICTOR_DISCLAIMER,
  downloadPredictorReportPdf,
  inspectAndExtractPdfText,
  runExamPatternPrediction,
  validateUploadedBytes,
} from '../../services/studifyEngine';

interface StudifyExamPredictorViewProps {
  isDark: boolean;
  allPapers: StudifyPaper[];
  predictorRuns: StudifyPredictorRun[];
  preselectedPaperIds?: string[];
  onSavePredictorRun: (run: StudifyPredictorRun) => void;
  onDeletePredictorRun: (runId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const StudifyExamPredictorView: React.FC<StudifyExamPredictorViewProps> = ({
  isDark,
  allPapers,
  predictorRuns,
  preselectedPaperIds = [],
  onSavePredictorRun,
  onDeletePredictorRun,
  onNotify,
}) => {
  const [board, setBoard] = useState<StudifyExamBoard>('CBSE');
  const [grade, setGrade] = useState<StudifyGradeLevel>('Class 12');
  const [subject, setSubject] = useState('Physics');
  const [targetExamName, setTargetExamName] = useState('Board Examination');
  const [targetYear, setTargetYear] = useState(new Date().getFullYear());
  const [totalMarks, setTotalMarks] = useState(70);
  const [timeAllowedMinutes, setTimeAllowedMinutes] = useState(180);

  const [selectedPaperIds, setSelectedPaperIds] = useState<string[]>(() => {
    if (preselectedPaperIds.length > 0) return preselectedPaperIds;
    return allPapers
      .filter((p) => p.subject.toLowerCase() === 'physics')
      .map((p) => p.id);
  });

  const [extraUploadedPdfs, setExtraUploadedPdfs] = useState<Array<{ name: string; extractedText: string }>>([]);
  const [pastedText, setPastedText] = useState('');
  const [extractingPdfs, setExtractingPdfs] = useState(false);
  const [activeRun, setActiveRun] = useState<StudifyPredictorRun | null>(predictorRuns[0] || null);
  const [showHintIds, setShowHintIds] = useState<Record<string, boolean>>({});

  const pdfInputRef = useRef<HTMLInputElement>(null);

  const cardBg = isDark ? 'bg-slate-900/80 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark ? 'bg-slate-950 border-slate-800 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  const matchingSubjectPapers = useMemo(() => {
    const subjLower = subject.trim().toLowerCase();
    return allPapers.slice().sort((a, b) => {
      const aMatch = a.subject.toLowerCase().includes(subjLower) ? 1 : 0;
      const bMatch = b.subject.toLowerCase().includes(subjLower) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return b.year - a.year;
    });
  }, [allPapers, subject]);

  const handleTogglePaper = (paperId: string) => {
    setSelectedPaperIds((prev) =>
      prev.includes(paperId) ? prev.filter((id) => id !== paperId) : [...prev, paperId]
    );
  };

  const handleDirectPdfUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setExtractingPdfs(true);
    try {
      const added: Array<{ name: string; extractedText: string }> = [];
      for (const f of Array.from(files)) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const val = await validateUploadedBytes(f.name, f.type, bytes);
        if (!val.ok) {
          onNotify('error', val.error || `Unsupported file "${f.name}"`);
          continue;
        }
        if (val.kind === 'pdf') {
          const parsed = await inspectAndExtractPdfText(bytes, 25);
          added.push({ name: f.name, extractedText: parsed.extractedText });
        } else if (val.kind === 'text') {
          added.push({ name: f.name, extractedText: new TextDecoder().decode(bytes) });
        }
      }
      if (added.length > 0) {
        setExtraUploadedPdfs((prev) => [...prev, ...added]);
        onNotify('success', `Extracted text from ${added.length} paper file(s) for pattern analysis.`);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not extract text from uploaded PDF.');
    } finally {
      setExtractingPdfs(false);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const handleRunPredictor = (e: React.FormEvent) => {
    e.preventDefault();
    const chosenPapers = allPapers.filter((p) => selectedPaperIds.includes(p.id));
    if (chosenPapers.length === 0 && extraUploadedPdfs.length === 0 && !pastedText.trim()) {
      onNotify('error', 'Select at least one question paper, upload a PDF, or paste previous paper questions first.');
      return;
    }

    const result = runExamPatternPrediction({
      board,
      grade,
      subject,
      targetExamName,
      targetYear,
      totalMarks,
      timeAllowedMinutes,
      papers: chosenPapers,
      uploadedPdfs: extraUploadedPdfs,
      extraPastedText: pastedText,
    });
    setActiveRun(result);
    onSavePredictorRun(result);
    onNotify('success', `Generated statistical study blueprint for ${result.subject} (${result.topicWeightages.length} topics ranked).`);
  };

  return (
    <div className="space-y-5">
      {/* Honest Disclaimer Notice */}
      <div
        className={`rounded-xl border px-4 py-3 flex items-start gap-3 text-xs ${
          isDark
            ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div>
          <strong>Transparency Notice:</strong> {PREDICTOR_DISCLAIMER}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Exam Predictor Setup & Source Picker */}
        <form onSubmit={handleRunPredictor} className={`xl:col-span-5 rounded-xl border p-5 space-y-4 ${cardBg}`}>
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-violet-500" />
              <span>Exam Pattern &amp; Topic Priority Analyzer</span>
            </h2>
            <p className={`text-xs mt-1 ${mutedText}`}>
              Enter your target exam details and supply past-year question papers. Studify analyzes real topic recurrence, mark weights, and repeated stems locally.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Class / Level</label>
              <select value={grade} onChange={(e) => setGrade(e.target.value as StudifyGradeLevel)} className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}>
                {STUDIFY_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Board / Exam</label>
              <select value={board} onChange={(e) => setBoard(e.target.value as StudifyExamBoard)} className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}>
                {STUDIFY_BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Subject</label>
              <input
                list="pred-subjects"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
              />
              <datalist id="pred-subjects">
                {STUDIFY_SUBJECTS.map((s) => <option key={s} value={s} />)}
              </datalist>
            </div>
            <div>
              <label className={`block text-xs font-semibold mb-1 ${mutedText}`}>Exam Name</label>
              <input
                type="text"
                value={targetExamName}
                onChange={(e) => setTargetExamName(e.target.value)}
                placeholder="e.g. Final Board"
                className={`w-full px-2.5 py-2 rounded-lg border text-xs ${inputBg}`}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 col-span-2">
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${mutedText}`}>Target Year</label>
                <select value={targetYear} onChange={(e) => setTargetYear(Number(e.target.value))} className={`w-full px-2 py-1.5 rounded-lg border text-xs font-mono ${inputBg}`}>
                  {STUDIFY_YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${mutedText}`}>Total Marks</label>
                <input
                  type="number"
                  min={20}
                  max={400}
                  value={totalMarks}
                  onChange={(e) => setTotalMarks(Number(e.target.value) || 80)}
                  className={`w-full px-2 py-1.5 rounded-lg border text-xs font-mono ${inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${mutedText}`}>Duration (m)</label>
                <input
                  type="number"
                  min={30}
                  max={360}
                  value={timeAllowedMinutes}
                  onChange={(e) => setTimeAllowedMinutes(Number(e.target.value) || 180)}
                  className={`w-full px-2 py-1.5 rounded-lg border text-xs font-mono ${inputBg}`}
                />
              </div>
            </div>
          </div>

          {/* Select Papers from Library / Uploads */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold">1. Select Library &amp; Uploaded Papers ({selectedPaperIds.length} chosen)</span>
              <button
                type="button"
                onClick={() =>
                  setSelectedPaperIds(
                    allPapers
                      .filter((p) => p.subject.toLowerCase().includes(subject.trim().toLowerCase()))
                      .map((p) => p.id)
                  )
                }
                className="text-indigo-500 hover:underline font-semibold cursor-pointer"
              >
                Auto-match {subject}
              </button>
            </div>
            <div className={`max-h-40 overflow-y-auto rounded-lg border divide-y ${isDark ? 'border-slate-800 divide-slate-800 bg-slate-950/60' : 'border-slate-200 divide-slate-100 bg-slate-50'}`}>
              {matchingSubjectPapers.map((p) => {
                const checked = selectedPaperIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleTogglePaper(p.id)}
                    className="w-full text-left px-3 py-2 flex items-start gap-2 hover:bg-indigo-500/10 cursor-pointer"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-violet-500 shrink-0 mt-0.5" />
                    ) : (
                      <Square className={`w-4 h-4 shrink-0 mt-0.5 ${mutedText}`} />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{p.title}</div>
                      <div className={`text-[10px] font-mono tabular-nums ${mutedText}`}>
                        {p.examBoard} · {p.subject} · {p.year} · {p.sourceType === 'reference' ? 'Reference' : 'Uploaded'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct PDF Upload into Predictor */}
          <div className="space-y-1.5">
            <span className="block text-xs font-bold">2. Or Upload Past Exam PDFs Directly</span>
            <input
              ref={pdfInputRef}
              type="file"
              multiple
              accept=".pdf,.txt,.md"
              onChange={(e) => handleDirectPdfUpload(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              disabled={extractingPdfs}
              onClick={() => pdfInputRef.current?.click()}
              className={`w-full py-2 rounded-lg border border-dashed text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                isDark ? 'border-slate-700 hover:border-violet-500' : 'border-slate-300 hover:border-violet-500'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-violet-500" />
              <span>{extractingPdfs ? 'Extracting PDF Text...' : 'Upload PDF / Text Papers for Analysis'}</span>
            </button>
            {extraUploadedPdfs.length > 0 && (
              <div className="space-y-1">
                {extraUploadedPdfs.map((up, idx) => (
                  <div key={idx} className={`text-[11px] flex items-center justify-between px-2 py-1 rounded ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                    <span className="truncate">{up.name}</span>
                    <button
                      type="button"
                      onClick={() => setExtraUploadedPdfs((arr) => arr.filter((_, i) => i !== idx))}
                      className="text-red-500 ml-2 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional Pasted Questions */}
          <div className="space-y-1">
            <span className="block text-xs font-bold">3. Optional Pasted Past Questions / Syllabus Topics</span>
            <textarea
              rows={3}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste questions (e.g. Q1. State Gauss law [5 marks]&#10;Q2. Derive Wheatstone bridge condition [3 marks])..."
              className={`w-full px-3 py-2 rounded-lg border text-xs resize-y ${inputBg}`}
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Analyze Patterns &amp; Generate Study Blueprint</span>
          </button>

          {/* Past Predictor Runs History */}
          {predictorRuns.length > 0 && (
            <div className={`pt-3 border-t space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-indigo-500" />
                <span>Saved Analysis Runs ({predictorRuns.length})</span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {predictorRuns.map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs ${
                      activeRun?.id === r.id
                        ? 'border-violet-500 bg-violet-500/10'
                        : isDark
                        ? 'border-slate-800'
                        : 'border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveRun(r)}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="font-semibold truncate">{r.subject} · {r.board} {r.grade}</div>
                      <div className={`text-[10px] font-mono tabular-nums ${mutedText}`}>
                        Conf: {r.confidenceScore}/100 · {r.sourceCount} source(s)
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeRun?.id === r.id) setActiveRun(null);
                        onDeletePredictorRun(r.id);
                      }}
                      className="text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Right: Results Output Workspace */}
        <div className="xl:col-span-7 space-y-5">
          {!activeRun ? (
            <div className={`rounded-xl border p-12 text-center space-y-3 ${cardBg}`}>
              <TrendingUp className="w-10 h-10 mx-auto text-violet-500" />
              <h3 className="text-base font-bold">Ready to Analyze Past Examination Patterns</h3>
              <p className={`text-xs max-w-md mx-auto ${mutedText}`}>
                Select previous papers on the left, upload your own PDFs, or paste sample questions, then click Analyze Patterns to view recurring topics, estimated weightage, confidence reasoning, and tailored practice prompts.
              </p>
            </div>
          ) : (
            <>
              {/* Summary + Confidence Explanation */}
              <div className={`rounded-xl border p-5 space-y-4 ${cardBg}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-violet-500">
                      Statistical Pattern Report · {activeRun.board} · {activeRun.grade} · {activeRun.targetYear}
                    </div>
                    <h3 className="text-lg font-bold mt-0.5">
                      {activeRun.subject} — {activeRun.targetExamName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadPredictorReportPdf(activeRun)}
                    className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF Blueprint</span>
                  </button>
                </div>

                {/* Confidence Meter & Explanation */}
                <div className={`rounded-lg border p-3.5 space-y-2 ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">Statistical Confidence Score</span>
                    <span className="font-mono font-bold tabular-nums text-violet-500">
                      {activeRun.confidenceScore} / 100
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        activeRun.confidenceScore >= 70
                          ? 'bg-emerald-500'
                          : activeRun.confidenceScore >= 45
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                      style={{ width: `${activeRun.confidenceScore}%` }}
                    />
                  </div>
                  <p className={`text-xs leading-relaxed ${mutedText}`}>{activeRun.confidenceExplanation}</p>
                </div>

                {/* Preparation Strategy */}
                <div className="space-y-1.5">
                  <div className="text-xs font-bold">Recommended Revision Priorities</div>
                  <ul className="space-y-1 text-xs">
                    {activeRun.preparationStrategy.map((tip, i) => (
                      <li key={i} className={`flex items-start gap-2 ${mutedText}`}>
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Topic Weightage Breakdown */}
              <div className={`rounded-xl border p-5 space-y-4 ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">Topic-Wise Recurrence &amp; Priority Breakdown</h4>
                  <span className={`text-xs font-mono tabular-nums ${mutedText}`}>
                    {activeRun.totalQuestionsAnalyzed} segments · {activeRun.totalMarks}M scale
                  </span>
                </div>

                <div className="space-y-3">
                  {activeRun.topicWeightages.map((tw) => (
                    <div
                      key={tw.topic}
                      className={`rounded-lg border p-3 space-y-2 ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/70 border-slate-200'}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-xs">{tw.topic}</div>
                        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                          <span
                            className={`font-bold ${
                              tw.priority === 'High'
                                ? 'text-emerald-500'
                                : tw.priority === 'Medium'
                                ? 'text-amber-500'
                                : mutedText
                            }`}
                          >
                            {tw.priority.toUpperCase()} PRIORITY
                          </span>
                          <span>{tw.weightPercent}% (~{tw.estimatedMarks}M)</span>
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            tw.priority === 'High' ? 'bg-emerald-500' : tw.priority === 'Medium' ? 'bg-amber-500' : 'bg-slate-400'
                          }`}
                          style={{ width: `${tw.weightPercent}%` }}
                        />
                      </div>

                      <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] ${mutedText}`}>
                        <span>
                          Appeared <strong className="font-mono tabular-nums">{tw.occurrences}x</strong> across{' '}
                          <strong className="font-mono tabular-nums">{tw.papersAppearedIn}</strong> source(s) · Difficulty: {tw.difficulty}
                        </span>
                        {tw.recurringConcepts.length > 0 && (
                          <span className="font-mono">Concepts: {tw.recurringConcepts.join(', ')}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Generated Practice Prompts */}
              <div className={`rounded-xl border p-5 space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-indigo-500" />
                    <span>Generated Practice Blueprint ({activeRun.practiceQuestions.length} Questions)</span>
                  </h4>
                  <span className={`text-[11px] ${mutedText}`}>Based on recurring supplied patterns</span>
                </div>

                <div className="space-y-2.5">
                  {activeRun.practiceQuestions.map((q) => (
                    <div
                      key={q.id}
                      className={`rounded-lg border p-3.5 space-y-1.5 ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50/70 border-slate-200'}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-xs leading-relaxed">
                          <span className="font-mono font-bold mr-1.5">Q{q.number}.</span>
                          <span>{q.text}</span>
                        </div>
                        <span className="text-xs font-mono font-bold tabular-nums shrink-0">[{q.marks}M]</span>
                      </div>
                      <div className={`flex items-center justify-between text-[11px] ${mutedText}`}>
                        <span>Topic: {q.topic}</span>
                        {q.solutionHint && (
                          <button
                            type="button"
                            onClick={() => setShowHintIds((m) => ({ ...m, [q.id]: !m[q.id] }))}
                            className="text-indigo-500 hover:underline font-semibold cursor-pointer"
                          >
                            {showHintIds[q.id] ? 'Hide Revision Hint' : 'Show Revision Hint'}
                          </button>
                        )}
                      </div>
                      {q.solutionHint && showHintIds[q.id] && (
                        <div className="text-[11px] font-mono text-indigo-500 pt-1">{q.solutionHint}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
