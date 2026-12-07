import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Cloud,
  HardDrive,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { AiChatConversation } from '../../services/aiChatStorage';

interface ChatSidebarProps {
  isDark: boolean;
  isOpen: boolean;
  onCloseMobile: () => void;
  conversations: AiChatConversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, newTitle: string) => Promise<void> | void;
  onToggleArchive: (id: string, archived: boolean) => Promise<void> | void;
  onTogglePin: (id: string, pinned: boolean) => Promise<void> | void;
  onDeleteConversation: (id: string) => Promise<void> | void;
  onOpenSettings: () => void;
  userDisplayName: string | null;
  isSignedIn: boolean;
  onRequestAuth?: () => void;
}

function getDateGroupLabel(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'Previous';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfItem) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 7) return 'Previous 7 days';
  if (diffDays <= 30) return 'Previous 30 days';
  return 'Older';
}

export const ChatSidebar: React.FC<ChatSidebarProps> = ({
  isDark,
  isOpen,
  onCloseMobile,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onToggleArchive,
  onTogglePin,
  onDeleteConversation,
  onOpenSettings,
  userDisplayName,
  isSignedIn,
  onRequestAuth,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<'active' | 'archived'>('active');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations
      .filter((c) => (viewFilter === 'archived' ? Boolean(c.archived) : !c.archived))
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.lastMessagePreview || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) {
          return a.pinned ? -1 : 1;
        }
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [conversations, searchQuery, viewFilter]);

  const groupedConversations = useMemo(() => {
    const groups: Array<{ label: string; items: AiChatConversation[] }> = [];
    const map = new Map<string, AiChatConversation[]>();

    for (const conv of filteredConversations) {
      const label = conv.pinned ? 'Pinned' : getDateGroupLabel(conv.updatedAt || conv.createdAt);
      const list = map.get(label) || [];
      list.push(conv);
      map.set(label, list);
    }

    const order = ['Pinned', 'Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older', 'Previous'];
    for (const label of order) {
      const items = map.get(label);
      if (items && items.length > 0) {
        groups.push({ label, items });
      }
    }
    return groups;
  }, [filteredConversations]);

  const commitRename = async (id: string) => {
    const cleaned = renameDraft.trim().slice(0, 120);
    setRenamingId(null);
    if (cleaned) {
      await onRenameConversation(id, cleaned);
    }
  };

  if (!isOpen) return null;

  return (
    <aside
      className={`fixed md:static inset-y-0 left-0 z-30 w-[280px] shrink-0 flex flex-col border-r transition-colors ${
        isDark
          ? 'bg-[#090d16] border-slate-800/90 text-slate-200'
          : 'bg-slate-50 border-slate-200 text-slate-800'
      }`}
    >
      {/* Top Action Bar */}
      <div className={`p-3 border-b ${isDark ? 'border-slate-800/80' : 'border-slate-200'}`}>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-semibold border transition-colors cursor-pointer ${
              isDark
                ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-900 shadow-xs'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>New chat</span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className={`md:hidden p-2 rounded-lg border cursor-pointer ${
              isDark
                ? 'border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                : 'border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Conversations */}
        <div className="relative mt-2.5">
          <Search
            className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${
              isDark ? 'text-slate-500' : 'text-slate-400'
            }`}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className={`w-full pl-8 pr-7 py-1.5 text-xs rounded-md border focus:outline-none transition-colors ${
              isDark
                ? 'bg-slate-950/70 border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-slate-600'
                : 'bg-white border-slate-200 text-slate-800 placeholder:text-slate-400 focus:border-slate-400'
            }`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Active vs Archived Filter */}
        <div
          className={`grid grid-cols-2 gap-1 mt-2.5 p-0.5 rounded-md border text-xs ${
            isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-200/60 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setViewFilter('active')}
            className={`py-1 rounded font-medium transition-colors cursor-pointer ${
              viewFilter === 'active'
                ? isDark
                  ? 'bg-slate-800 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Chats ({conversations.filter((c) => !c.archived).length})
          </button>
          <button
            type="button"
            onClick={() => setViewFilter('archived')}
            className={`py-1 rounded font-medium transition-colors cursor-pointer ${
              viewFilter === 'archived'
                ? isDark
                  ? 'bg-slate-800 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Archived ({conversations.filter((c) => Boolean(c.archived)).length})
          </button>
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4">
        {groupedConversations.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare
              className={`w-7 h-7 mx-auto mb-2 opacity-40 ${
                isDark ? 'text-slate-500' : 'text-slate-400'
              }`}
            />
            <p className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {searchQuery
                ? 'No matching conversations'
                : viewFilter === 'archived'
                  ? 'No archived chats'
                  : 'No saved conversations yet'}
            </p>
            <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
              {viewFilter === 'active' && !searchQuery
                ? 'Start a message to create your first chat.'
                : 'Try adjusting your search or filter.'}
            </p>
          </div>
        ) : (
          groupedConversations.map((group) => (
            <div key={group.label}>
              <div
                className={`px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isRenaming = renamingId === conv.id;
                  const isConfirmingDelete = confirmDeleteId === conv.id;
                  const isMenuOpen = menuOpenId === conv.id;

                  return (
                    <div key={conv.id} className="relative group">
                      {isRenaming ? (
                        <div
                          className={`flex items-center gap-1 p-1.5 rounded-lg border ${
                            isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-300'
                          }`}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRename(conv.id);
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            className={`flex-1 min-w-0 px-2 py-1 text-xs rounded focus:outline-none ${
                              isDark ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-900'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => void commitRename(conv.id)}
                            className="p-1 text-emerald-500 hover:bg-emerald-500/10 rounded cursor-pointer"
                            title="Save title"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : isConfirmingDelete ? (
                        <div
                          className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs ${
                            isDark
                              ? 'bg-red-950/40 border-red-800/70 text-red-200'
                              : 'bg-red-50 border-red-200 text-red-800'
                          }`}
                        >
                          <span className="truncate font-medium">Delete this chat?</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                setConfirmDeleteId(null);
                                await onDeleteConversation(conv.id);
                              }}
                              className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold hover:bg-red-500 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className={`px-2 py-0.5 rounded cursor-pointer ${
                                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-200'
                              }`}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`flex items-center rounded-lg transition-colors ${
                            isActive
                              ? isDark
                                ? 'bg-slate-800/90 text-white'
                                : 'bg-slate-200/80 text-slate-900'
                              : isDark
                                ? 'text-slate-300 hover:bg-slate-900/90'
                                : 'text-slate-700 hover:bg-slate-200/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              onSelectConversation(conv.id);
                              onCloseMobile();
                            }}
                            className="flex-1 min-w-0 text-left px-2.5 py-2 flex items-center gap-2 cursor-pointer"
                          >
                            {conv.pinned ? (
                              <Pin className="w-3.5 h-3.5 shrink-0 text-sky-400" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                            )}
                            <span className="truncate text-[13px] font-medium">{conv.title}</span>
                          </button>

                          <button
                            type="button"
                            aria-label="Conversation actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpenId(isMenuOpen ? null : conv.id);
                            }}
                            className={`p-1.5 mr-1 rounded transition-opacity cursor-pointer ${
                              isMenuOpen || isActive
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            } ${isDark ? 'hover:bg-slate-700 text-slate-300' : 'hover:bg-slate-300/70 text-slate-600'}`}
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {isMenuOpen && !isRenaming && !isConfirmingDelete && (
                        <div
                          className={`absolute right-1 top-9 z-40 w-40 py-1 rounded-lg border shadow-lg text-xs ${
                            isDark
                              ? 'bg-slate-900 border-slate-700 text-slate-200'
                              : 'bg-white border-slate-200 text-slate-800'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setRenameDraft(conv.title);
                              setRenamingId(conv.id);
                            }}
                            className={`w-full px-3 py-1.5 text-left flex items-center gap-2 cursor-pointer ${
                              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              void onTogglePin(conv.id, !conv.pinned);
                            }}
                            className={`w-full px-3 py-1.5 text-left flex items-center gap-2 cursor-pointer ${
                              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                            <span>{conv.pinned ? 'Unpin' : 'Pin chat'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              void onToggleArchive(conv.id, !conv.archived);
                            }}
                            className={`w-full px-3 py-1.5 text-left flex items-center gap-2 cursor-pointer ${
                              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                            }`}
                          >
                            {conv.archived ? (
                              <>
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                <span>Unarchive</span>
                              </>
                            ) : (
                              <>
                                <Archive className="w-3.5 h-3.5" />
                                <span>Archive</span>
                              </>
                            )}
                          </button>
                          <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`} />
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpenId(null);
                              setConfirmDeleteId(conv.id);
                            }}
                            className={`w-full px-3 py-1.5 text-left flex items-center gap-2 text-red-500 cursor-pointer ${
                              isDark ? 'hover:bg-red-950/40' : 'hover:bg-red-50'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer: Sync Status & Settings */}
      <div
        className={`p-3 border-t space-y-2 ${
          isDark ? 'border-slate-800/80 bg-[#070b12]' : 'border-slate-200 bg-slate-100/70'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {isSignedIn ? (
              <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
            ) : (
              <HardDrive className="w-3.5 h-3.5 shrink-0 text-amber-500" />
            )}
            <div className="min-w-0">
              <div className="font-medium truncate">
                {isSignedIn ? userDisplayName || 'Signed-in account' : 'Guest session'}
              </div>
              <div className={`text-[11px] truncate ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                {isSignedIn ? 'Cloud history synced' : 'Saved locally in browser'}
              </div>
            </div>
          </div>

          {!isSignedIn && onRequestAuth && (
            <button
              type="button"
              onClick={onRequestAuth}
              className="px-2 py-1 rounded text-[11px] font-semibold bg-sky-600 hover:bg-sky-500 text-white shrink-0 cursor-pointer"
            >
              Sign in
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            isDark
              ? 'border-slate-800 hover:bg-slate-800/80 text-slate-300'
              : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Personalization & Settings</span>
        </button>
      </div>
    </aside>
  );
};
