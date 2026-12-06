import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebaseConfig';

export type StudifyExamBoard =
  | 'CBSE'
  | 'ICSE'
  | 'JEE Main'
  | 'JEE Advanced'
  | 'NEET UG'
  | 'State Board'
  | 'University'
  | 'Custom';

export type StudifyGradeLevel =
  | 'Class 9'
  | 'Class 10'
  | 'Class 11'
  | 'Class 12'
  | 'Competitive'
  | 'Undergraduate';

export interface StudifyQuestionChoice {
  key: 'A' | 'B' | 'C' | 'D';
  text: string;
}

export interface StudifyQuestion {
  id: string;
  number: number;
  section: string;
  text: string;
  marks: number;
  type: 'mcq' | 'short_answer' | 'long_answer' | 'numerical';
  topic?: string;
  choices?: StudifyQuestionChoice[];
  formula?: string;
  solutionHint?: string;
}

export interface StudifyPaperSection {
  id: string;
  name: string;
  title: string;
  instructions: string;
  totalMarks: number;
  questions: StudifyQuestion[];
}

export interface StudifyPaper {
  id: string;
  title: string;
  examBoard: StudifyExamBoard;
  grade: StudifyGradeLevel;
  subject: string;
  year: number;
  chapter?: string;
  totalMarks: number;
  timeAllowedMinutes: number;
  description: string;
  sourceType: 'reference' | 'uploaded' | 'resource';
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  pageCount: number;
  folderId: string | null;
  blobId?: string;
  imageBlobIds?: string[];
  extractedText?: string;
  tags: string[];
  sections: StudifyPaperSection[];
  personalRating?: number;
  personalNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type StudifyProjectColor = 'indigo' | 'emerald' | 'amber' | 'cyan' | 'rose' | 'violet';

export interface StudifyProjectTask {
  id: string;
  title: string;
  completed: boolean;
  priority: 'high' | 'medium' | 'low';
  dueDate?: string;
}

export interface StudifyNoteAttachmentPage {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blobId: string;
}

export interface StudifyNoteAttachment {
  id: string;
  title: string;
  kind: 'pdf' | 'photo-set';
  pages: StudifyNoteAttachmentPage[];
  createdAt: string;
}

export interface StudifyProjectNote {
  id: string;
  title: string;
  content: string;
  tags: string[];
  isPinned?: boolean;
  updatedAt: string;
}

export interface StudifyProjectResource {
  id: string;
  title: string;
  url: string;
  type: 'link' | 'video' | 'doc' | 'book';
  notes?: string;
}

export interface StudifyProject {
  id: string;
  title: string;
  subject: string;
  examBoard: string;
  targetExam: string;
  targetDate?: string;
  color: StudifyProjectColor;
  description: string;
  status: 'active' | 'completed' | 'archived';
  paperIds: string[];
  tasks: StudifyProjectTask[];
  notes: StudifyProjectNote[];
  noteAttachments: StudifyNoteAttachment[];
  resources: StudifyProjectResource[];
  createdAt: string;
  updatedAt: string;
}

export type StudifyQuickCaptureType = 'thought' | 'formula' | 'doubt' | 'resource';

export interface StudifyQuickCapture {
  id: string;
  title?: string;
  content: string;
  type: StudifyQuickCaptureType;
  projectId?: string;
  tags: string[];
  isResolved: boolean;
  createdAt: string;
}

export interface StudifyFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface StudifyTopicWeightage {
  topic: string;
  weightPercent: number;
  predictedQuestionCount: number;
  estimatedMarks: number;
  occurrences: number;
  papersAppearedIn: number;
  priority: 'High' | 'Medium' | 'Low';
  difficulty: 'easy' | 'medium' | 'hard';
  recurringConcepts: string[];
}

export interface StudifyPredictorRun {
  id: string;
  board: StudifyExamBoard;
  grade: StudifyGradeLevel;
  subject: string;
  targetExamName: string;
  targetYear: number;
  sourceCount: number;
  sourceNames: string[];
  totalQuestionsAnalyzed: number;
  totalWordsAnalyzed: number;
  confidenceScore: number;
  confidenceExplanation: string;
  totalMarks: number;
  timeAllowedMinutes: number;
  topicWeightages: StudifyTopicWeightage[];
  practiceQuestions: StudifyQuestion[];
  preparationStrategy: string[];
  disclaimer: string;
  createdAt: string;
}

export interface StudifyProfile {
  name: string;
  email: string;
  institution: string;
  grade: StudifyGradeLevel;
  targetExam: StudifyExamBoard;
  targetYear: number;
  subjects: string[];
  dailyStudyGoalMinutes: number;
}

export interface StudifyWorkspaceState {
  profile: StudifyProfile;
  papers: StudifyPaper[]; // User-uploaded papers and personal resources only
  bookmarks: string[];
  recentPaperIds: string[];
  projects: StudifyProject[];
  quickCaptures: StudifyQuickCapture[];
  folders: StudifyFolder[];
  predictorRuns: StudifyPredictorRun[];
  lastActiveProjectId: string | null;
  theme: 'light' | 'dark';
}

export interface StudifyBlobRecord {
  storageKey: string;
  ownerUid: string;
  blobId: string;
  fileName: string;
  mimeType: string;
  buffer: ArrayBuffer;
  updatedAt: string;
}

const DB_NAME = 'ishai_studify_private_v1';
const STORE_NAME = 'studify_blobs';
const DB_VERSION = 1;

function getScopeUid(explicitUid?: string | null): string {
  return auth.currentUser?.uid || explicitUid || 'guest_local';
}

function getLocalMetaKey(uid: string): string {
  return `ishai_studify_meta_${uid}`;
}

function getBlobKey(uid: string, blobId: string): string {
  return `${uid}::${blobId}`;
}

export function createDefaultStudifyProfile(
  userEmail?: string | null,
  displayName?: string | null
): StudifyProfile {
  return {
    name: displayName?.trim() || (userEmail ? userEmail.split('@')[0] : 'Student'),
    email: userEmail || '',
    institution: '',
    grade: 'Class 12',
    targetExam: 'CBSE',
    targetYear: new Date().getFullYear(),
    subjects: ['Mathematics', 'Physics', 'Chemistry'],
    dailyStudyGoalMinutes: 120,
  };
}

// ============================================================================
// Private Per-User IndexedDB Binary Storage (PDFs, Images, Note Scans)
// ============================================================================

function openStudifyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open Studify local file storage.'));
  });
}

export async function saveStudifyBlob(
  blobId: string,
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const database = await openStudifyDb();
  const copy = new Uint8Array(bytes.slice(0));
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const payload: StudifyBlobRecord = {
      storageKey: getBlobKey(uid, blobId),
      ownerUid: uid,
      blobId,
      fileName: fileName.slice(0, 180),
      mimeType: mimeType.slice(0, 100),
      buffer: copy.buffer,
      updatedAt: new Date().toISOString(),
    };
    tx.objectStore(STORE_NAME).put(payload);
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Failed to store Studify file locally.'));
    };
  });
}

export async function loadStudifyBlob(
  blobId: string,
  explicitUid?: string | null
): Promise<{ bytes: Uint8Array; mimeType: string; fileName: string } | null> {
  const uid = getScopeUid(explicitUid);
  const database = await openStudifyDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(getBlobKey(uid, blobId));
    req.onsuccess = () => {
      const row = req.result as StudifyBlobRecord | undefined;
      database.close();
      if (!row || row.ownerUid !== uid || !row.buffer) {
        resolve(null);
        return;
      }
      resolve({
        bytes: new Uint8Array(row.buffer),
        mimeType: row.mimeType || 'application/octet-stream',
        fileName: row.fileName || 'document',
      });
    };
    req.onerror = () => {
      database.close();
      reject(req.error || new Error('Failed to load Studify file from local storage.'));
    };
  });
}

export async function deleteStudifyBlob(
  blobId: string,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const database = await openStudifyDb();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(getBlobKey(uid, blobId));
    tx.oncomplete = () => {
      database.close();
      resolve();
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error('Failed to delete Studify file from local storage.'));
    };
  });
}

// ============================================================================
// Private Per-User Firestore + Scoped LocalStorage Synchronization
// ============================================================================

function sanitizePaperForFirestore(p: StudifyPaper): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    id: String(p.id).slice(0, 80),
    title: String(p.title || 'Untitled Paper').slice(0, 200),
    examBoard: String(p.examBoard || 'CBSE').slice(0, 40),
    grade: String(p.grade || 'Class 12').slice(0, 40),
    subject: String(p.subject || 'General').slice(0, 80),
    year: Number(p.year) || new Date().getFullYear(),
    totalMarks: Number(p.totalMarks) || 80,
    timeAllowedMinutes: Number(p.timeAllowedMinutes) || 180,
    description: String(p.description || '').slice(0, 800),
    sourceType: p.sourceType === 'resource' ? 'resource' : p.sourceType === 'reference' ? 'reference' : 'uploaded',
    fileName: String(p.fileName || 'document.pdf').slice(0, 180),
    fileSizeBytes: Number(p.fileSizeBytes) || 0,
    mimeType: String(p.mimeType || 'application/pdf').slice(0, 80),
    pageCount: Number(p.pageCount) || 1,
    folderId: p.folderId ? String(p.folderId).slice(0, 64) : null,
    tags: Array.isArray(p.tags) ? p.tags.slice(0, 12).map((t) => String(t).slice(0, 40)) : [],
    // Keep extractedText compact so Firestore doc stays comfortably well under 1MB
    extractedText: p.extractedText ? String(p.extractedText).slice(0, 12000) : '',
    sections: Array.isArray(p.sections) ? p.sections.slice(0, 10) : [],
    createdAt: String(p.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(p.updatedAt || new Date().toISOString()).slice(0, 64),
  };
  if (p.chapter) clean.chapter = String(p.chapter).slice(0, 120);
  if (p.blobId) clean.blobId = String(p.blobId).slice(0, 80);
  if (Array.isArray(p.imageBlobIds) && p.imageBlobIds.length > 0) {
    clean.imageBlobIds = p.imageBlobIds.slice(0, 40).map((id) => String(id).slice(0, 80));
  }
  if (typeof p.personalRating === 'number') clean.personalRating = p.personalRating;
  if (p.personalNotes) clean.personalNotes = String(p.personalNotes).slice(0, 1500);
  return clean;
}

function sanitizeProjectForFirestore(proj: StudifyProject): Record<string, unknown> {
  return {
    id: String(proj.id).slice(0, 80),
    title: String(proj.title || 'Untitled Project').slice(0, 140),
    subject: String(proj.subject || '').slice(0, 80),
    examBoard: String(proj.examBoard || '').slice(0, 40),
    targetExam: String(proj.targetExam || '').slice(0, 120),
    targetDate: proj.targetDate ? String(proj.targetDate).slice(0, 40) : '',
    color: String(proj.color || 'indigo').slice(0, 20),
    description: String(proj.description || '').slice(0, 600),
    status: proj.status === 'completed' || proj.status === 'archived' ? proj.status : 'active',
    paperIds: Array.isArray(proj.paperIds) ? proj.paperIds.slice(0, 80).map((id) => String(id).slice(0, 80)) : [],
    tasks: Array.isArray(proj.tasks) ? proj.tasks.slice(0, 100) : [],
    notes: Array.isArray(proj.notes)
      ? proj.notes.slice(0, 60).map((n) => ({
          ...n,
          content: String(n.content || '').slice(0, 8000),
        }))
      : [],
    noteAttachments: Array.isArray(proj.noteAttachments) ? proj.noteAttachments.slice(0, 40) : [],
    resources: Array.isArray(proj.resources) ? proj.resources.slice(0, 60) : [],
    createdAt: String(proj.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(proj.updatedAt || new Date().toISOString()).slice(0, 64),
  };
}

export async function loadPrivateStudifyState(
  explicitUid?: string | null,
  userEmail?: string | null,
  displayName?: string | null
): Promise<StudifyWorkspaceState> {
  const uid = getScopeUid(explicitUid);
  const fallback: StudifyWorkspaceState = {
    profile: createDefaultStudifyProfile(userEmail, displayName),
    papers: [],
    bookmarks: [],
    recentPaperIds: [],
    projects: [],
    quickCaptures: [],
    folders: [],
    predictorRuns: [],
    lastActiveProjectId: null,
    theme: 'light',
  };

  let localState: StudifyWorkspaceState = fallback;
  try {
    const raw = localStorage.getItem(getLocalMetaKey(uid));
    if (raw) {
      const parsed = JSON.parse(raw);
      localState = {
        profile: parsed.profile ? { ...fallback.profile, ...parsed.profile } : fallback.profile,
        papers: Array.isArray(parsed.papers) ? parsed.papers : [],
        bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
        recentPaperIds: Array.isArray(parsed.recentPaperIds) ? parsed.recentPaperIds : [],
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        quickCaptures: Array.isArray(parsed.quickCaptures) ? parsed.quickCaptures : [],
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        predictorRuns: Array.isArray(parsed.predictorRuns) ? parsed.predictorRuns : [],
        lastActiveProjectId: typeof parsed.lastActiveProjectId === 'string' ? parsed.lastActiveProjectId : null,
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
      };
    }
  } catch {
    localState = fallback;
  }

  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) {
    return localState;
  }

  const docPath = `user_studify_records/${authedUid}`;
  try {
    const snap = await getDoc(doc(db, 'user_studify_records', authedUid));
    if (snap.exists()) {
      const data = snap.data();
      const merged: StudifyWorkspaceState = {
        profile: data.profile ? { ...fallback.profile, ...data.profile } : localState.profile,
        papers: Array.isArray(data.papers) ? data.papers : localState.papers,
        bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : localState.bookmarks,
        recentPaperIds: Array.isArray(data.recent_paper_ids) ? data.recent_paper_ids : localState.recentPaperIds,
        projects: Array.isArray(data.projects) ? data.projects : localState.projects,
        quickCaptures: Array.isArray(data.quick_captures) ? data.quick_captures : localState.quickCaptures,
        folders: Array.isArray(data.folders) ? data.folders : localState.folders,
        predictorRuns: Array.isArray(data.predictor_runs) ? data.predictor_runs : localState.predictorRuns,
        lastActiveProjectId:
          typeof data.last_active_project_id === 'string'
            ? data.last_active_project_id
            : localState.lastActiveProjectId,
        theme: data.theme === 'dark' ? 'dark' : 'light',
      };
      try {
        localStorage.setItem(getLocalMetaKey(uid), JSON.stringify(merged));
      } catch {
        // ignore quota limits
      }
      return merged;
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, docPath);
    } catch {
      // Fall back gracefully to scoped local cache
    }
  }

  return localState;
}

export async function savePrivateStudifyState(
  state: StudifyWorkspaceState,
  explicitUid?: string | null
): Promise<void> {
  const uid = getScopeUid(explicitUid);
  const boundedState: StudifyWorkspaceState = {
    profile: state.profile,
    papers: state.papers.slice(0, 150),
    bookmarks: state.bookmarks.slice(0, 200),
    recentPaperIds: state.recentPaperIds.slice(0, 30),
    projects: state.projects.slice(0, 60),
    quickCaptures: state.quickCaptures.slice(0, 150),
    folders: state.folders.slice(0, 50),
    predictorRuns: state.predictorRuns.slice(0, 40),
    lastActiveProjectId: state.lastActiveProjectId || null,
    theme: state.theme === 'dark' ? 'dark' : 'light',
  };

  try {
    localStorage.setItem(getLocalMetaKey(uid), JSON.stringify(boundedState));
  } catch {
    // ignore quota limits
  }

  const authedUid = auth.currentUser?.uid;
  if (!authedUid || authedUid !== uid) return;

  const docPath = `user_studify_records/${authedUid}`;
  try {
    const payload: Record<string, unknown> = {
      user_id: authedUid,
      profile: {
        name: String(boundedState.profile.name || 'Student').slice(0, 100),
        email: String(boundedState.profile.email || '').slice(0, 120),
        institution: String(boundedState.profile.institution || '').slice(0, 150),
        grade: String(boundedState.profile.grade || 'Class 12').slice(0, 40),
        targetExam: String(boundedState.profile.targetExam || 'CBSE').slice(0, 40),
        targetYear: Number(boundedState.profile.targetYear) || new Date().getFullYear(),
        subjects: Array.isArray(boundedState.profile.subjects)
          ? boundedState.profile.subjects.slice(0, 12).map((s) => String(s).slice(0, 60))
          : [],
        dailyStudyGoalMinutes: Number(boundedState.profile.dailyStudyGoalMinutes) || 120,
      },
      papers: boundedState.papers.map(sanitizePaperForFirestore),
      bookmarks: boundedState.bookmarks.map((id) => String(id).slice(0, 80)),
      recent_paper_ids: boundedState.recentPaperIds.map((id) => String(id).slice(0, 80)),
      projects: boundedState.projects.map(sanitizeProjectForFirestore),
      quick_captures: boundedState.quickCaptures.slice(0, 150),
      folders: boundedState.folders.slice(0, 50),
      predictor_runs: boundedState.predictorRuns.slice(0, 20),
      theme: boundedState.theme,
      updated_at: new Date().toISOString(),
    };
    if (boundedState.lastActiveProjectId) {
      payload.last_active_project_id = String(boundedState.lastActiveProjectId).slice(0, 80);
    }

    await setDoc(doc(db, 'user_studify_records', authedUid), payload);
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    } catch {
      // Keep local workspace operational even if offline
    }
  }
}
