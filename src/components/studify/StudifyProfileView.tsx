import React, { useState } from 'react';
import {
  User,
  GraduationCap,
  Save,
  CheckCircle2,
  Cloud,
  HardDrive,
  Plus,
  X,
} from 'lucide-react';
import {
  StudifyExamBoard,
  StudifyGradeLevel,
  StudifyProfile,
} from '../../services/studifyStorage';
import {
  STUDIFY_BOARDS,
  STUDIFY_GRADES,
  STUDIFY_YEARS,
} from '../../services/studifyCatalog';

interface StudifyProfileViewProps {
  isDark: boolean;
  profile: StudifyProfile;
  isAuthenticated: boolean;
  stats: {
    bookmarks: number;
    uploads: number;
    projects: number;
    tasksCompleted: number;
    captures: number;
    predictorRuns: number;
  };
  onSaveProfile: (next: StudifyProfile) => void;
}

export const StudifyProfileView: React.FC<StudifyProfileViewProps> = ({
  isDark,
  profile,
  isAuthenticated,
  stats,
  onSaveProfile,
}) => {
  const [form, setForm] = useState<StudifyProfile>(profile);
  const [newSubject, setNewSubject] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const cardBg = isDark
    ? 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-800 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  const handleAddSubject = () => {
    const clean = newSubject.trim();
    if (!clean) return;
    if (!form.subjects.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setForm({ ...form, subjects: [...form.subjects, clean] });
    }
    setNewSubject('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      ...form,
      name: form.name.trim() || 'Student',
      institution: form.institution.trim(),
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className={`rounded-xl border p-5 sm:p-6 ${cardBg}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-indigo-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
              {(form.name || 'S').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h1 className="text-lg font-bold flex items-center gap-2">
                <span>Student Profile &amp; Academic Preferences</span>
              </h1>
              <p className={`text-xs mt-0.5 flex items-center gap-1.5 ${mutedText}`}>
                {isAuthenticated ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Synced privately to your ISHAI Firebase account ({profile.email || 'Signed In'})</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3.5 h-3.5 text-amber-500" />
                    <span>Local browser storage mode (sign in to ISHAI for cloud sync across devices)</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className={`text-xs font-mono tabular-nums ${mutedText}`}>
            {form.targetExam} · {form.grade} · {form.targetYear}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Full Name</label>
              <div className="relative">
                <User className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={`w-full pl-9 pr-3 py-2 rounded-lg border text-sm ${inputBg}`}
                  placeholder="Enter your name"
                />
              </div>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>School / College / Coaching</label>
              <div className="relative">
                <GraduationCap className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${mutedText}`} />
                <input
                  type="text"
                  value={form.institution}
                  onChange={(e) => setForm({ ...form, institution: e.target.value })}
                  className={`w-full pl-9 pr-3 py-2 rounded-lg border text-sm ${inputBg}`}
                  placeholder="Optional institution name"
                />
              </div>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Current Class / Level</label>
              <select
                value={form.grade}
                onChange={(e) => setForm({ ...form, grade: e.target.value as StudifyGradeLevel })}
                className={`w-full px-3 py-2 rounded-lg border text-sm ${inputBg}`}
              >
                {STUDIFY_GRADES.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Target Exam / Board</label>
              <select
                value={form.targetExam}
                onChange={(e) => setForm({ ...form, targetExam: e.target.value as StudifyExamBoard })}
                className={`w-full px-3 py-2 rounded-lg border text-sm ${inputBg}`}
              >
                {STUDIFY_BOARDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Target Exam Year</label>
              <select
                value={form.targetYear}
                onChange={(e) => setForm({ ...form, targetYear: Number(e.target.value) })}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-mono tabular-nums ${inputBg}`}
              >
                {STUDIFY_YEARS.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Daily Study Goal (Minutes)</label>
              <input
                type="number"
                min={15}
                max={720}
                step={15}
                value={form.dailyStudyGoalMinutes}
                onChange={(e) => setForm({ ...form, dailyStudyGoalMinutes: Number(e.target.value) || 120 })}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-mono tabular-nums ${inputBg}`}
              />
            </div>
          </div>

          <div>
            <label className={`block text-xs font-semibold mb-1.5 ${mutedText}`}>Your Focus Subjects</label>
            <div className="flex flex-wrap gap-2 mb-2.5">
              {form.subjects.map((sub) => (
                <span
                  key={sub}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                    isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-800'
                  }`}
                >
                  <span>{sub}</span>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, subjects: form.subjects.filter((s) => s !== sub) })}
                    className="hover:text-red-500 cursor-pointer"
                    aria-label={`Remove ${sub}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2 max-w-md">
              <input
                type="text"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubject();
                  }
                }}
                placeholder="Add subject (e.g. Organic Chemistry)"
                className={`flex-1 px-3 py-1.5 rounded-lg border text-xs ${inputBg}`}
              />
              <button
                type="button"
                onClick={handleAddSubject}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="pt-2 flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Profile</span>
            </button>
            {savedNotice && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Profile saved</span>
              </span>
            )}
          </div>
        </form>
      </div>

      {/* Real Activity Overview */}
      <div className={`rounded-xl border p-5 ${cardBg}`}>
        <h2 className="text-sm font-bold mb-3">Your Real Study Activity Summary</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
          {[
            { label: 'Saved Papers', value: stats.bookmarks },
            { label: 'Uploads', value: stats.uploads },
            { label: 'Projects', value: stats.projects },
            { label: 'Tasks Done', value: stats.tasksCompleted },
            { label: 'Captures', value: stats.captures },
            { label: 'Predictions', value: stats.predictorRuns },
          ].map((item) => (
            <div
              key={item.label}
              className={`p-3 rounded-lg border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200'}`}
            >
              <div className="text-lg font-bold font-mono tabular-nums">{item.value}</div>
              <div className={`text-[11px] mt-0.5 ${mutedText}`}>{item.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
