import React, { useState } from 'react';
import { RotateCcw, Save, X } from 'lucide-react';
import {
  DEFAULT_CHAT_PREFERENCES,
  type AiChatPreferences,
  type ChatDetailLevel,
  type ChatLanguage,
  type ChatStyle,
} from '../../services/aiChatStorage';

interface ChatSettingsModalProps {
  preferences: AiChatPreferences;
  isDark: boolean;
  onSave: (next: AiChatPreferences) => Promise<void> | void;
  onClose: () => void;
}

const STYLE_OPTIONS: Array<{ value: ChatStyle; label: string; desc: string }> = [
  { value: 'balanced', label: 'Balanced', desc: 'Natural, clear, and well-rounded replies' },
  { value: 'precise', label: 'Precise', desc: 'Analytical, structured, and verification-first' },
  { value: 'creative', label: 'Creative', desc: 'Expressive brainstorming and engaging prose' },
  { value: 'coding', label: 'Coding & Technical', desc: 'Idiomatic code, architecture, and edge cases' },
];

const LANGUAGE_OPTIONS: Array<{ value: ChatLanguage; label: string }> = [
  { value: 'auto', label: 'Auto (English / Hindi / Hinglish)' },
  { value: 'english', label: 'English' },
  { value: 'hindi', label: 'Hindi (हिन्दी)' },
  { value: 'hinglish', label: 'Hinglish (Roman Hindi + English)' },
];

const DETAIL_OPTIONS: Array<{ value: ChatDetailLevel; label: string; desc: string }> = [
  { value: 'concise', label: 'Concise', desc: 'Focused and direct' },
  { value: 'balanced', label: 'Balanced', desc: 'Matches question depth' },
  { value: 'detailed', label: 'Detailed', desc: 'In-depth explanations & examples' },
];

export const ChatSettingsModal: React.FC<ChatSettingsModalProps> = ({
  preferences,
  isDark,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<AiChatPreferences>({ ...preferences });
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        ...draft,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft({
      ...draft,
      ...DEFAULT_CHAT_PREFERENCES,
    });
  };

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div
        className={`w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-[#0f172a] border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div>
            <h2 className="text-base font-bold">AI Chat Personalization</h2>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Customize tone, language, response depth, and custom instructions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className={`p-1.5 rounded-lg cursor-pointer ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[78vh] overflow-y-auto">
          {/* Theme */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-2 opacity-75">
              Appearance Theme
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDraft({ ...draft, theme: mode })}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold capitalize text-left transition-colors cursor-pointer ${
                    draft.theme === mode
                      ? 'border-sky-500 bg-sky-500/10 text-sky-400'
                      : isDark
                        ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {mode === 'dark' ? 'Dark Mode' : 'Light Mode'}
                </button>
              ))}
            </div>
          </div>

          {/* Response Style */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-2 opacity-75">
              Response Style
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, style: opt.value })}
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    draft.style === opt.value
                      ? isDark
                        ? 'border-sky-500 bg-sky-500/10 text-white'
                        : 'border-blue-600 bg-blue-50 text-blue-950'
                      : isDark
                        ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Preferred Language */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-2 opacity-75">
              Preferred Language
            </label>
            <select
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value as ChatLanguage })}
              className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none ${
                isDark
                  ? 'bg-slate-900 border-slate-700 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Response Length */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider mb-2 opacity-75">
              Response Length & Depth
            </label>
            <div className="grid grid-cols-3 gap-2">
              {DETAIL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDraft({ ...draft, detailLevel: opt.value })}
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    draft.detailLevel === opt.value
                      ? isDark
                        ? 'border-sky-500 bg-sky-500/10 text-white'
                        : 'border-blue-600 bg-blue-50 text-blue-950'
                      : isDark
                        ? 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Optional Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer ${
                isDark ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div>
                <div className="text-xs font-semibold">Web Search Default</div>
                <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Start new chats with search on
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.webSearchEnabled}
                onChange={(e) => setDraft({ ...draft, webSearchEnabled: e.target.checked })}
                className="w-4 h-4 accent-sky-500"
              />
            </label>

            <label
              className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer ${
                isDark ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div>
                <div className="text-xs font-semibold">Auto Read Aloud</div>
                <div className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Speak finished replies aloud
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.voiceReadAloud}
                onChange={(e) => setDraft({ ...draft, voiceReadAloud: e.target.checked })}
                className="w-4 h-4 accent-sky-500"
              />
            </label>
          </div>

          {/* Custom Instructions */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider opacity-75">
                Custom Instructions
              </label>
              <span className={`text-[11px] tabular-nums ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                {draft.customInstructions.length}/1200
              </span>
            </div>
            <textarea
              rows={3}
              maxLength={1200}
              value={draft.customInstructions}
              onChange={(e) => setDraft({ ...draft, customInstructions: e.target.value })}
              placeholder="e.g., Always explain complex topics with practical examples, keep TypeScript strict, or call me by my first name..."
              className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none resize-y ${
                isDark
                  ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500'
                  : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-blue-500'
              }`}
            />
          </div>

          <div
            className={`flex items-center justify-between pt-3 border-t ${
              isDark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={handleReset}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset defaults</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                  isDark
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
