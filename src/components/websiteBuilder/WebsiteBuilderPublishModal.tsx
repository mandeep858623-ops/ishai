import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { auth } from '../../firebaseConfig';
import {
  loadProjectDeployments,
  saveProjectDeploymentRecord,
  type WebsiteBuilderDeployment,
  type WebsiteBuilderProject,
} from '../../services/websiteBuilderStorage';

interface VercelConnectionStatus {
  configured: boolean;
  connected: boolean;
  freeFirst: boolean;
  planHint: string;
  teamConfigured: boolean;
  username?: string;
  name?: string;
  missingEnvVars?: string[];
  message: string;
}

interface ValidationResult {
  valid: boolean;
  errors: Array<{ path: string; message: string }>;
  warnings: string[];
}

interface DeploymentLogEntry {
  timestamp: number;
  type: string;
  text: string;
}

interface WebsiteBuilderPublishModalProps {
  project: WebsiteBuilderProject;
  authToken?: string | null;
  isGuestUser: boolean;
  onRequestAuth: (mode?: 'signin' | 'signup') => void;
  onProjectDeployed: (updatedFields: Partial<WebsiteBuilderProject>) => Promise<void>;
  onClose: () => void;
}

export const WebsiteBuilderPublishModal: React.FC<WebsiteBuilderPublishModalProps> = ({
  project,
  authToken,
  isGuestUser,
  onRequestAuth,
  onProjectDeployed,
  onClose,
}) => {
  const [vercelStatus, setVercelStatus] = useState<VercelConnectionStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [deployments, setDeployments] = useState<WebsiteBuilderDeployment[]>([]);

  const [targetEnv, setTargetEnv] = useState<'production' | 'preview'>('production');
  const [isDeploying, setIsDeploying] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [activeDeploymentId, setActiveDeploymentId] = useState<string | null>(null);
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>('');
  const [liveUrl, setLiveUrl] = useState<string>(project.publishedUrl || '');
  const [inspectorUrl, setInspectorUrl] = useState<string>('');
  const [buildLogs, setBuildLogs] = useState<DeploymentLogEntry[]>([]);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const resolveBearerToken = async (): Promise<string> => {
    try {
      if (auth.currentUser) {
        const fresh = await auth.currentUser.getIdToken();
        if (fresh) return fresh;
      }
    } catch {}
    return authToken || '';
  };

  const refreshDiagnostics = async () => {
    setStatusLoading(true);
    try {
      const [statusRes, valRes, history] = await Promise.all([
        fetch('/api/website-builder/vercel/status').then((r) => r.json()),
        fetch('/api/website-builder/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: project.files, assets: project.assets }),
        }).then((r) => r.json()),
        loadProjectDeployments(project.ownerUid, project.id),
      ]);
      setVercelStatus(statusRes);
      setValidation(valRes);
      setDeployments(history);
    } catch (err: any) {
      setDeployError(err?.message || 'Unable to verify pre-publish diagnostics.');
    } finally {
      setStatusLoading(false);
    }
  };

  useEffect(() => {
    void refreshDiagnostics();
  }, [project.id]);

  useEffect(() => {
    if (!activeDeploymentId) return;
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const token = await resolveBearerToken();
        if (!token) return;
        const res = await fetch(
          `/api/website-builder/vercel/deployments/${encodeURIComponent(activeDeploymentId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = await res.json();
        if (cancelled || !data?.success || !data?.deployment) return;

        const dep = data.deployment;
        const status = String(dep.status || 'BUILDING').toUpperCase();
        setLiveStatus(status);
        if (dep.url) setLiveUrl(dep.url);
        if (dep.inspectorUrl) setInspectorUrl(dep.inspectorUrl);
        if (Array.isArray(dep.logs)) setBuildLogs(dep.logs);

        if (activeRecordId) {
          const updatedRecord: WebsiteBuilderDeployment = {
            id: activeRecordId,
            projectId: project.id,
            ownerUid: project.ownerUid,
            vercelDeploymentId: activeDeploymentId,
            vercelProjectName: dep.vercelProjectName || project.vercelProjectName || project.name,
            url: dep.url || liveUrl || '',
            inspectorUrl: dep.inspectorUrl || '',
            status: (['QUEUED', 'BUILDING', 'READY', 'ERROR', 'CANCELED'].includes(status)
              ? status
              : 'BUILDING') as WebsiteBuilderDeployment['status'],
            target: targetEnv,
            errorMessage: dep.errorMessage || '',
            createdAt:
              deployments.find((d) => d.id === activeRecordId)?.createdAt ||
              new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          void saveProjectDeploymentRecord(updatedRecord).then(() => {
            setDeployments((prev) => [
              updatedRecord,
              ...prev.filter((p) => p.id !== updatedRecord.id),
            ]);
          });
        }

        if (status === 'READY') {
          setIsDeploying(false);
          await onProjectDeployed({
            vercelProjectId: dep.vercelProjectId || project.vercelProjectId,
            vercelProjectName: dep.vercelProjectName || project.vercelProjectName,
            publishedUrl: dep.url || liveUrl,
            lastDeploymentId: activeDeploymentId,
            lastDeploymentStatus: 'READY',
          });
          return;
        }

        if (status === 'ERROR' || status === 'CANCELED') {
          setIsDeploying(false);
          setDeployError(dep.errorMessage || `Deployment finished with status ${status}.`);
          await onProjectDeployed({
            lastDeploymentId: activeDeploymentId,
            lastDeploymentStatus: status as 'ERROR' | 'CANCELED',
          });
          return;
        }

        timer = window.setTimeout(poll, 2600);
      } catch (err: any) {
        if (!cancelled) {
          setIsDeploying(false);
          setDeployError(err?.message || 'Lost connection while polling Vercel deployment.');
        }
      }
    };

    timer = window.setTimeout(poll, 1600);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [activeDeploymentId]);

  const handleConfirmPublish = async () => {
    setDeployError(null);
    if (isGuestUser) {
      setDeployError('Sign in with your ISHAI or Google account before deploying to Vercel.');
      return;
    }
    if (!vercelStatus?.connected) {
      setDeployError(
        vercelStatus?.message ||
          'VERCEL_TOKEN must be configured on the server before deploying.'
      );
      return;
    }
    if (validation && !validation.valid) {
      setDeployError('Fix syntax or project validation errors before publishing.');
      return;
    }

    setIsDeploying(true);
    setLiveStatus('QUEUED');
    setBuildLogs([]);

    try {
      const token = await resolveBearerToken();
      if (!token) {
        throw new Error('Authentication token unavailable. Please sign in again.');
      }

      const res = await fetch('/api/website-builder/vercel/deploy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          projectName: project.name,
          projectSlug: project.name,
          existingVercelProjectName: project.vercelProjectName,
          framework: project.framework,
          files: project.files,
          assets: project.assets,
          target: targetEnv,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success || !data?.deployment) {
        throw new Error(data?.error || `Deployment request failed (HTTP ${res.status}).`);
      }

      const dep = data.deployment;
      const recId = `dep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const record: WebsiteBuilderDeployment = {
        id: recId,
        projectId: project.id,
        ownerUid: project.ownerUid,
        vercelDeploymentId: dep.vercelDeploymentId,
        vercelProjectName: dep.vercelProjectName,
        url: dep.url || dep.deploymentUrl || '',
        inspectorUrl: dep.inspectorUrl || '',
        status: (dep.status || 'QUEUED') as WebsiteBuilderDeployment['status'],
        target: targetEnv,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveProjectDeploymentRecord(record);
      setDeployments((prev) => [record, ...prev]);
      setActiveRecordId(recId);
      setActiveDeploymentId(dep.vercelDeploymentId);
      setLiveUrl(record.url);
      setInspectorUrl(record.inspectorUrl || '');
      setLiveStatus(record.status);

      await onProjectDeployed({
        vercelProjectId: dep.vercelProjectId || project.vercelProjectId,
        vercelProjectName: dep.vercelProjectName,
        lastDeploymentId: dep.vercelDeploymentId,
        lastDeploymentStatus: record.status,
      });
    } catch (err: any) {
      setIsDeploying(false);
      setLiveStatus('ERROR');
      setDeployError(err?.message || 'Failed initiating Vercel deployment.');
    }
  };

  const handleCopyUrl = async (urlToCopy: string) => {
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {}
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Rocket className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                Publish to Vercel — {project.name}
              </h2>
              <p className="text-xs text-slate-400">
                Real cloud build and HTTPS deployment via official Vercel API
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void refreshDiagnostics()}
              className="p-2 rounded-lg border border-slate-800 hover:bg-slate-900 text-slate-300 cursor-pointer"
              title="Refresh Vercel status"
            >
              <RefreshCw className={`w-4 h-4 ${statusLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg border border-slate-800 hover:bg-slate-900 text-slate-300 cursor-pointer"
              aria-label="Close publish panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-3.5 text-xs text-slate-300 space-y-1">
            <div className="font-semibold text-sky-300">
              Free-First Hosting (Vercel Hobby Tier)
            </div>
            <p className="text-slate-400 leading-relaxed">
              Personal projects deploy to Vercel’s free Hobby tier (<code className="text-slate-200">*.vercel.app</code> HTTPS URL included, zero automatic upgrades or charges). Paid Vercel Pro or custom team scopes apply only if you configure a paid <code className="text-slate-200">VERCEL_TEAM_ID</code> in your backend secrets.
            </p>
          </div>

          {isGuestUser && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-amber-100">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>You must sign in with an ISHAI or Google account to publish live websites.</span>
              </div>
              <button
                type="button"
                onClick={() => onRequestAuth('signin')}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Vercel Connection</span>
                {statusLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                ) : vercelStatus?.connected ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                )}
              </div>
              {statusLoading ? (
                <p className="text-xs text-slate-500">Checking backend Vercel token...</p>
              ) : vercelStatus?.connected ? (
                <div className="text-xs space-y-1">
                  <div className="text-emerald-300 font-medium">
                    Connected as {vercelStatus.username || vercelStatus.name}
                  </div>
                  <div className="text-slate-400">{vercelStatus.message}</div>
                </div>
              ) : (
                <div className="text-xs space-y-1.5">
                  <div className="text-amber-300 font-medium">
                    {vercelStatus?.configured ? 'Token Invalid' : 'Setup Required (VERCEL_TOKEN)'}
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    {vercelStatus?.message ||
                      'Add VERCEL_TOKEN in Settings → Secrets to enable real cloud publishing.'}
                  </p>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">Pre-Publish Checks</span>
                {validation?.valid ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                )}
              </div>
              {validation ? (
                validation.valid ? (
                  <div className="text-xs text-slate-400 space-y-1">
                    <div className="text-emerald-300 font-medium">
                      All {project.files.length} source files &amp; {project.assets.length} assets verified
                    </div>
                    {validation.warnings.map((w, idx) => (
                      <div key={idx} className="text-amber-300">
                        {w}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-rose-300 space-y-1">
                    {validation.errors.map((e, i) => (
                      <div key={i}>
                        <span className="font-semibold">{e.path}:</span> {e.message}
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-500">Validating project structure...</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-white">Deployment Environment</div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeploying}
                  onClick={() => setTargetEnv('production')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    targetEnv === 'production'
                      ? 'bg-emerald-600/20 border-emerald-400 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  Production (Live URL)
                </button>
                <button
                  type="button"
                  disabled={isDeploying}
                  onClick={() => setTargetEnv('preview')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    targetEnv === 'preview'
                      ? 'bg-sky-600/20 border-sky-400 text-sky-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  Preview Branch
                </button>
              </div>
              {project.vercelProjectName && (
                <div className="text-[11px] text-slate-400 pt-1">
                  Republishing updates existing Vercel project: <code className="text-slate-200">{project.vercelProjectName}</code>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isDeploying || isGuestUser || !vercelStatus?.connected || (validation !== null && !validation.valid)}
              onClick={() => void handleConfirmPublish()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-bold text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDeploying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{liveStatus || 'Deploying...'}</span>
                </>
              ) : (
                <>
                  <Rocket className="w-4 h-4" />
                  <span>{project.publishedUrl ? 'Confirm & Republish' : 'Confirm & Publish Live'}</span>
                </>
              )}
            </button>
          </div>

          {deployError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
              {deployError}
            </div>
          )}

          {liveUrl && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="text-xs font-semibold text-emerald-300 flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5" />
                  <span>
                    {liveStatus === 'READY'
                      ? 'Live HTTPS Website Ready'
                      : liveStatus
                      ? `Deployment Status: ${liveStatus}`
                      : 'Published Website URL'}
                  </span>
                </div>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-sm font-mono text-white hover:text-emerald-300 truncate"
                >
                  {liveUrl}
                </a>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl(liveUrl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                </button>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                >
                  <span>Visit Live Site</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                {inspectorUrl && (
                  <a
                    href={inspectorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                  >
                    <span>Vercel</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {buildLogs.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-black/70 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-800 flex items-center gap-2 text-xs font-semibold text-slate-300">
                <Terminal className="w-3.5 h-3.5 text-sky-400" />
                <span>Vercel Cloud Build Output</span>
              </div>
              <div className="max-h-44 overflow-y-auto p-3 font-mono text-[11px] space-y-1 text-slate-300 tabular-nums">
                {buildLogs.map((log, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="text-slate-600 shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                    <span className={log.type === 'stderr' ? 'text-rose-300' : 'text-slate-200'}>
                      {log.text}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Deployment History
            </h3>
            {deployments.length === 0 ? (
              <p className="text-xs text-slate-500">No deployments recorded for this project yet.</p>
            ) : (
              <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
                {deployments.slice(0, 8).map((d) => (
                  <div
                    key={d.id}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-semibold uppercase ${
                          d.status === 'READY'
                            ? 'text-emerald-400'
                            : d.status === 'ERROR'
                            ? 'text-rose-400'
                            : 'text-sky-400'
                        }`}
                      >
                        {d.status}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-300 capitalize">{d.target}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-400 tabular-nums">
                        {new Date(d.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {d.url && (
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-400 hover:text-sky-300 truncate max-w-xs flex items-center gap-1"
                      >
                        <span className="truncate">{d.url.replace(/^https?:\/\//, '')}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
