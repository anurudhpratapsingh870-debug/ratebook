import { useEffect, useRef, useState } from 'react';
import {
  CloudDownload,
  FileSpreadsheet,
  FileText,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  downloadDriveFileAsFile,
  downloadGmailAttachmentAsFile,
  listDrivePriceFiles,
  listGmailSupplierAttachments,
  type GmailAttachmentItem,
  type GoogleDrivePriceFile,
} from '../lib/googleWorkspace';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

interface GoogleImportModalProps {
  open: boolean;
  title?: string;
  workspaceToken: string | null;
  workspaceBusy: boolean;
  workspaceError: string | null;
  onConnectWorkspace: () => Promise<string | null>;
  onClose: () => void;
  onFileSelected: (file: File) => void;
}

export function GoogleImportModal({
  open,
  title = 'Import from Google Drive or Gmail',
  workspaceToken,
  workspaceBusy,
  workspaceError,
  onConnectWorkspace,
  onClose,
  onFileSelected,
}: GoogleImportModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(open, modalRef, onClose);

  const [sourceTab, setSourceTab] = useState<'drive' | 'gmail'>('drive');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<GoogleDrivePriceFile[]>([]);
  const [gmailAttachments, setGmailAttachments] = useState<GmailAttachmentItem[]>([]);

  const loadSource = async (token: string, tab: 'drive' | 'gmail', q: string) => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'drive') {
        const files = await listDrivePriceFiles(token, q);
        setDriveFiles(files);
      } else {
        const attachments = await listGmailSupplierAttachments(token, q);
        setGmailAttachments(attachments);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load files from Google Workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !workspaceToken) return;
    void loadSource(workspaceToken, sourceTab, '');
  }, [open, workspaceToken, sourceTab]);

  if (!open) return null;

  const handleImportDrive = async (file: GoogleDrivePriceFile) => {
    if (!workspaceToken) return;
    setDownloadingId(file.id);
    setError(null);
    try {
      const browserFile = await downloadDriveFileAsFile(workspaceToken, file);
      onFileSelected(browserFile);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to download Drive file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleImportGmail = async (item: GmailAttachmentItem) => {
    if (!workspaceToken) return;
    const key = `${item.messageId}:${item.attachmentId}`;
    setDownloadingId(key);
    setError(null);
    try {
      const browserFile = await downloadGmailAttachmentAsFile(workspaceToken, item);
      onFileSelected(browserFile);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to download Gmail attachment.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111318]/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-xl border border-[#E2E6EE] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#111318]">{title}</h2>
            <p className="text-xs text-[#475569]">
              Pull supplier CSV, Excel, PDF, or Google Sheets directly into your audit
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google import dialog"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!workspaceToken ? (
          <div className="p-8 text-center space-y-4">
            <ShieldCheck className="w-6 h-6 text-[#0D6E66] mx-auto" />
            <div className="space-y-1.5 max-w-md mx-auto">
              <h3 className="font-display text-base font-semibold text-[#111318]">
                Connect Google Workspace
              </h3>
              <p className="text-xs text-[#475569] leading-relaxed">
                Authorize Gmail, Google Drive, and Google Sheets in one click. Your OAuth token
                stays strictly in browser memory for this session and is cleared on sign-out.
              </p>
            </div>
            {workspaceError && (
              <div className="max-w-md mx-auto px-3 py-2 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]">
                {workspaceError}
              </div>
            )}
            <div className="pt-1 flex justify-center gap-2">
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={async () => {
                  const tok = await onConnectWorkspace();
                  if (tok) {
                    void loadSource(tok, sourceTab, '');
                  }
                }}
                className="rb-btn-primary px-5 py-2.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
              >
                {workspaceBusy ? 'Connecting Google...' : 'Connect Gmail, Drive & Sheets'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rb-btn-secondary px-4 py-2.5 text-xs font-medium rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Source Tabs & Search */}
            <div className="px-5 py-3 bg-[#F8F9FB] border-b border-[#E2E6EE] flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 bg-[#E2E6EE]/70 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setSourceTab('drive')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                    sourceTab === 'drive'
                      ? 'bg-white text-[#111318] shadow-xs'
                      : 'text-[#475569] hover:text-[#111318]'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#0D6E66]" />
                  Drive &amp; Sheets
                </button>
                <button
                  type="button"
                  onClick={() => setSourceTab('gmail')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                    sourceTab === 'gmail'
                      ? 'bg-white text-[#111318] shadow-xs'
                      : 'text-[#475569] hover:text-[#111318]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5 text-[#BE123C]" />
                  Gmail Attachments
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadSource(workspaceToken, sourceTab, search);
                }}
                className="flex items-center gap-1.5 flex-1 sm:flex-initial"
              >
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#475569] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                      sourceTab === 'drive' ? 'Filter file name...' : 'Search sender or subject...'
                    }
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="rb-btn-secondary p-1.5 rounded-lg cursor-pointer disabled:opacity-50"
                  title="Refresh list"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#475569] ${loading ? 'animate-spin' : ''}`} />
                </button>
              </form>
            </div>

            {error && (
              <div className="mx-5 mt-3 px-3 py-2 bg-[#FFF1F2] border border-[#FECDD3] rounded-lg text-xs text-[#9F1239]">
                {error}
              </div>
            )}

            {/* List Body */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#F1F4F8] min-h-[260px]">
              {loading ? (
                <div className="p-10 text-center text-xs text-[#475569]">
                  Loading {sourceTab === 'drive' ? 'Google Drive & Sheets' : 'Gmail supplier attachments'}...
                </div>
              ) : sourceTab === 'drive' ? (
                driveFiles.length === 0 ? (
                  <div className="p-10 text-center text-xs text-[#475569]">
                    No CSV, Excel, PDF, or Google Sheet files matched your Drive filter.
                  </div>
                ) : (
                  driveFiles.map((file) => {
                    const isSheet = file.mimeType === 'application/vnd.google-apps.spreadsheet';
                    const isBusy = downloadingId === file.id;
                    return (
                      <div
                        key={file.id}
                        className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8F9FB]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {isSheet ? (
                            <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-[#4338CA] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#111318] truncate">
                              {file.name}
                            </div>
                            <div className="text-[11px] font-mono text-[#475569]">
                              {isSheet ? 'Google Sheet (auto-exports CSV)' : file.mimeType.split('/').pop()} ·{' '}
                              {file.modifiedTime?.slice(0, 10) || 'Recent'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(downloadingId)}
                          onClick={() => void handleImportDrive(file)}
                          className="rb-btn-primary px-3 py-1.5 text-xs font-medium rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Importing...' : 'Import'}
                        </button>
                      </div>
                    );
                  })
                )
              ) : gmailAttachments.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#475569]">
                  No recent Gmail messages found with CSV, Excel, or PDF attachments.
                </div>
              ) : (
                gmailAttachments.map((item) => {
                  const key = `${item.messageId}:${item.attachmentId}`;
                  const isBusy = downloadingId === key;
                  return (
                    <div
                      key={key}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F8F9FB]"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#111318] truncate">
                          {item.filename}
                        </div>
                        <div className="text-xs text-[#475569] truncate">{item.subject}</div>
                        <div className="text-[11px] font-mono text-[#64748B] truncate">
                          {item.from} · {item.date.slice(0, 16)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(downloadingId)}
                        onClick={() => void handleImportGmail(item)}
                        className="rb-btn-primary px-3 py-1.5 text-xs font-medium rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? 'Importing...' : 'Import'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
