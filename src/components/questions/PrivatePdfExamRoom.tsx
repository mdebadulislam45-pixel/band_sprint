import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Lock,
  Globe,
  Play,
  Sparkles,
  Trash2,
  Upload,
  AlertCircle,
  Loader2,
  Clock,
  ClipboardPaste,
  CheckCircle2,
  Eye
} from 'lucide-react';
import {
  PrivatePdfExam,
  VerifiedExamTrack,
  VerifiedModule,
  VerifiedQuestionSet,
  convertPrivatePdfToExam,
  deletePrivatePdfExam,
  extractPublicPdfExamViaApi,
  extractTextFromPdfFile,
  inspectPdfFile,
  loadPrivatePdfExams,
  publishPublicPdfExam,
  savePrivatePdfExam
} from '../../services/verifiedQuestionBankService';
import { VerifiedDrillPlayer } from './VerifiedDrillPlayer';
import { soundManager } from '../../utils/audioEffects';

interface PrivatePdfExamRoomProps {
  onShowToast: (msg: string) => void;
  onPublishedPublicDrill?: (drill: VerifiedQuestionSet) => void;
}

type PublishMode = 'public' | 'private';
type InputSource = 'pdf' | 'paste';

export const PrivatePdfExamRoom: React.FC<PrivatePdfExamRoomProps> = ({
  onShowToast,
  onPublishedPublicDrill
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [publishMode, setPublishMode] = useState<PublishMode>('public');
  const [inputSource, setInputSource] = useState<InputSource>('pdf');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(3);

  const [pastedLabel, setPastedLabel] = useState<string>('');
  const [pastedText, setPastedText] = useState<string>('');

  const [moduleHint, setModuleHint] = useState<VerifiedModule | 'auto'>('auto');
  const [examTrack, setExamTrack] = useState<VerifiedExamTrack>('Academic');
  const [targetBand, setTargetBand] = useState<number>(7.5);

  const [isInspecting, setIsInspecting] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [statusStep, setStatusStep] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [publicDraft, setPublicDraft] = useState<Omit<
    VerifiedQuestionSet,
    'createdBy' | '_isCloudSynced'
  > | null>(null);
  const [previewPublicDrill, setPreviewPublicDrill] = useState<VerifiedQuestionSet | null>(null);

  const [savedExams, setSavedExams] = useState<PrivatePdfExam[]>([]);
  const [activeExam, setActiveExam] = useState<PrivatePdfExam | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setSavedExams(loadPrivatePdfExams());
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('Please choose a valid .pdf file.');
      return;
    }

    if (file.size > 45 * 1024 * 1024) {
      setErrorMsg(
        'PDF exceeds 45MB browser memory limit. Please select a single book volume or smaller excerpt.'
      );
      return;
    }

    setIsInspecting(true);
    try {
      const meta = await inspectPdfFile(file);
      setSelectedFile(file);
      setTotalPages(meta.pageCount);
      setStartPage(1);
      setEndPage(Math.min(3, meta.pageCount));
      onShowToast(`Loaded "${meta.fileName}" (${meta.pageCount} pages) locally in your browser.`);
    } catch (err: any) {
      setErrorMsg(
        err?.message || 'Could not read this PDF file. Ensure it is not password-protected.'
      );
      setSelectedFile(null);
      setTotalPages(0);
    } finally {
      setIsInspecting(false);
    }
  };

  const canExtract =
    inputSource === 'pdf'
      ? Boolean(selectedFile)
      : pastedText.trim().length >= 120;

  const handleExtractOrConvert = async () => {
    if (!canExtract || isConverting || isInspecting) return;
    setErrorMsg(null);
    setIsConverting(true);

    try {
      let extractedText = '';
      let sourceName = 'Pasted IELTS Practice Excerpt';
      let pageRangeLabel = 'Pasted Text';

      if (inputSource === 'pdf' && selectedFile) {
        const safeStart = Math.max(1, Math.min(totalPages || 1, startPage));
        const safeEnd = Math.max(safeStart, Math.min(totalPages || safeStart, endPage));
        const cappedEnd = Math.min(safeEnd, safeStart + 7);
        sourceName = selectedFile.name;
        pageRangeLabel = `Pages ${safeStart}–${cappedEnd}`;

        setStatusStep(`Extracting text from pages ${safeStart}–${cappedEnd} on your device...`);
        const extracted = await extractTextFromPdfFile(selectedFile, safeStart, cappedEnd);

        if (extracted.text.trim().length < 120) {
          throw new Error(
            `Pages ${safeStart}–${cappedEnd} contained very little selectable text. If this PDF is a scanned image book, try a text-searchable PDF or switch to "Paste Passage / Exam Text".`
          );
        }
        extractedText = extracted.text;
      } else {
        extractedText = pastedText.trim().slice(0, 23000);
        if (extractedText.length < 120) {
          throw new Error('Please paste at least 120 characters of passage, transcript, or prompt text.');
        }
        if (pastedLabel.trim()) {
          sourceName = pastedLabel.trim().slice(0, 120);
        }
      }

      if (publishMode === 'private') {
        setStatusStep('Building your Private Split-Screen CD Exam Mock Test...');
        const exam = await convertPrivatePdfToExam({
          extractedText,
          fileName: sourceName,
          pageRangeLabel,
          moduleHint
        });

        const updated = savePrivatePdfExam(exam);
        setSavedExams(updated);
        setActiveExam(exam);
        soundManager.playSuccess();
        onShowToast(
          `Private CD-IELTS room ready (${exam.questions.length} interactive questions).`
        );
      } else {
        setStatusStep('Structuring & verifying questions for the Public Question Bank...');
        const draft = await extractPublicPdfExamViaApi({
          extractedText,
          fileName: sourceName,
          pageRangeLabel,
          moduleHint,
          examTrack,
          targetBand
        });
        setPublicDraft(draft);
        soundManager.playSuccess();
        onShowToast(
          `Extracted ${draft.questions?.length || 0} questions. Review details below before publishing.`
        );
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Could not process this excerpt. Please try 2–4 pages of a single passage or paste cleaner text.'
      );
    } finally {
      setIsConverting(false);
      setStatusStep('');
    }
  };

  const handlePublishPublicDraft = async () => {
    if (!publicDraft || isPublishing) return;
    setErrorMsg(null);
    setIsPublishing(true);

    try {
      const saved = await publishPublicPdfExam(publicDraft);
      setPublicDraft(null);
      soundManager.playSuccess();
      onShowToast(
        `Published "${saved.title}" to the Public Question Bank & Mock Tests!`
      );
      onPublishedPublicDrill?.(saved);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not publish exam set right now. Please try again.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleDeleteExam = (id: string) => {
    const updated = deletePrivatePdfExam(id);
    setSavedExams(updated);
    setConfirmDeleteId(null);
    onShowToast('Private PDF test removed from this device.');
  };

  if (previewPublicDrill) {
    return (
      <VerifiedDrillPlayer
        drill={previewPublicDrill}
        onBack={() => setPreviewPublicDrill(null)}
        onShowToast={onShowToast}
      />
    );
  }

  if (activeExam) {
    return (
      <VerifiedDrillPlayer
        privateExam={activeExam}
        onBack={() => setActiveExam(null)}
        onShowToast={onShowToast}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Destination Toggle & Overview Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#0F4C45]/25 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#0F4C45]/30 text-[#0F4C45] dark:text-[#7CD4C4] flex items-center justify-center shrink-0">
              {publishMode === 'public' ? (
                <Globe className="w-5 h-5 text-[#0F4C45] dark:text-[#F4A62A]" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {publishMode === 'public'
                  ? 'Public IELTS / PDF Exam Importer'
                  : 'Private "Practice Your Own PDF" Mock Test'}
              </h3>
              <p className="text-xs text-[#566664] dark:text-[#96B0AC] leading-relaxed">
                {publishMode === 'public' ? (
                  <>
                    Extract passages, scripts, and up to 20 structured questions from any authorized IELTS PDF or pasted text, edit metadata before publishing, and share straight into the{' '}
                    <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">
                      Public Question Bank &amp; Mock Tests
                    </strong>
                    .
                  </>
                ) : (
                  <>
                    Select 2–8 pages from a personal study PDF or paste an excerpt to launch a{' '}
                    <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">
                      Split-Screen Computer-Delivered IELTS
                    </strong>{' '}
                    test stored strictly on your browser.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA] dark:border-[#1E3330] shrink-0 self-start">
            <button
              type="button"
              onClick={() => {
                setPublishMode('public');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
                publishMode === 'public'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-[#EEF3F1]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Public Bank &amp; Mocks</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPublishMode('private');
                setPublicDraft(null);
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
                publishMode === 'private'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-[#EEF3F1]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Private (Browser)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Input Source Card (Upload PDF or Paste Text) */}
      <div className="bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            1. Choose Input Source
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInputSource('pdf');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition ${
                inputSource === 'pdf'
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1716] text-[#566664] dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload .PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setInputSource('paste');
                setErrorMsg(null);
              }}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition ${
                inputSource === 'paste'
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1716] text-[#566664] dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330]'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Paste Passage / Text</span>
            </button>
          </div>
        </div>

        {inputSource === 'pdf' ? (
          <>
            <div
              onClick={() => !isConverting && fileInputRef.current?.click()}
              className="p-7 border-2 border-dashed border-[#0F4C45]/35 hover:border-[#0F4C45] rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1716] text-center cursor-pointer transition space-y-2.5"
            >
              <div className="w-12 h-12 rounded-xl bg-[#0F4C45]/10 dark:bg-[#0F4C45]/30 text-[#0F4C45] dark:text-[#7CD4C4] flex items-center justify-center mx-auto">
                {isInspecting ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : (
                  <Upload className="w-6 h-6" />
                )}
              </div>
              <div className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {selectedFile
                  ? selectedFile.name
                  : 'Choose an Authorized IELTS .PDF from Your Device'}
              </div>
              <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
                {selectedFile
                  ? `${totalPages} pages detected · Click to pick a different PDF`
                  : 'Text-searchable .PDF files up to 45MB · Extracted cleanly via pdf.js'}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {selectedFile && totalPages > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    Start Page (1–{totalPages})
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={startPage}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(totalPages, Number(e.target.value) || 1));
                      setStartPage(val);
                      if (endPage < val) setEndPage(Math.min(totalPages, val + 2));
                    }}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1]"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    End Page (max 8 pages)
                  </span>
                  <input
                    type="number"
                    min={startPage}
                    max={Math.min(totalPages, startPage + 7)}
                    value={endPage}
                    onChange={(e) => {
                      const val = Math.max(
                        startPage,
                        Math.min(totalPages, Number(e.target.value) || startPage)
                      );
                      setEndPage(Math.min(val, startPage + 7));
                    }}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1]"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    Section Type
                  </span>
                  <select
                    value={moduleHint}
                    onChange={(e) => setModuleHint(e.target.value as VerifiedModule | 'auto')}
                    className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
                  >
                    <option value="auto">Auto-Detect Section</option>
                    <option value="reading">Reading Passage</option>
                    <option value="listening">Listening Script</option>
                    <option value="writing">Writing Prompt</option>
                    <option value="speaking">Speaking Cue Card</option>
                  </select>
                </label>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Source Book / Set Label (optional)
                </span>
                <input
                  type="text"
                  value={pastedLabel}
                  onChange={(e) => setPastedLabel(e.target.value)}
                  maxLength={120}
                  placeholder="e.g., Volume 19 Test 2 Reading Passage 1"
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
                />
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Section Type
                </span>
                <select
                  value={moduleHint}
                  onChange={(e) => setModuleHint(e.target.value as VerifiedModule | 'auto')}
                  className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
                >
                  <option value="auto">Auto-Detect Section</option>
                  <option value="reading">Reading Passage</option>
                  <option value="listening">Listening Script</option>
                  <option value="writing">Writing Prompt</option>
                  <option value="speaking">Speaking Cue Card</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Paste Passage, Questions, Transcript, or Prompt (120–24,000 chars)
                </span>
                <span className="font-mono text-[11px] text-[#566664] dark:text-[#96B0AC]">
                  {pastedText.trim().length.toLocaleString()} chars
                </span>
              </div>
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                rows={8}
                placeholder="Paste any authorized passage + questions, Listening script, Writing Task 1/2 prompt, or Speaking cue card here..."
                className="w-full p-3.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45] leading-relaxed"
              />
            </label>
          </div>
        )}

        {/* Public Publish Metadata Controls */}
        {publishMode === 'public' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-[#D3DDDA]/60 dark:border-[#1E3330]">
            <label className="space-y-1.5 pt-2">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Exam Track
              </span>
              <select
                value={examTrack}
                onChange={(e) => setExamTrack(e.target.value as VerifiedExamTrack)}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
              >
                <option value="Academic">Academic</option>
                <option value="General Training">General Training</option>
              </select>
            </label>

            <label className="space-y-1.5 pt-2">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Target Difficulty Band
              </span>
              <select
                value={targetBand}
                onChange={(e) => setTargetBand(Number(e.target.value))}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1]"
              >
                {[6.0, 6.5, 7.0, 7.5, 8.0, 8.5].map((b) => (
                  <option key={b} value={b}>
                    Band {b.toFixed(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#566664] dark:text-[#96B0AC]">
            Tip: For a full practice book, extract 1 passage or test section (2–5 pages) at a time for the cleanest CD-IELTS layout.
          </div>

          <button
            type="button"
            disabled={!canExtract || isConverting || isInspecting}
            onClick={handleExtractOrConvert}
            className="min-h-[46px] w-full justify-center px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0D3833] text-white text-xs sm:w-auto sm:px-5 sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isConverting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{statusStep || 'Extracting...'}</span>
              </>
            ) : publishMode === 'public' ? (
              <>
                <Sparkles className="w-4 h-4 text-[#F4A62A]" />
                <span>Extract &amp; Preview Public Exam Set</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-[#F4A62A]" />
                <span>Launch Private CD-IELTS Room</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Review & Edit Card before Publishing Public Set */}
      {publishMode === 'public' && publicDraft && (
        <div className="bg-white dark:bg-[#11201E] border-2 border-[#0F4C45]/50 rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D3DDDA] dark:border-[#1E3330] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Ready to Publish · {publicDraft.questions?.length || 0} Questions Extracted</span>
              </div>
              <h4 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Review &amp; Edit Before Publishing
              </h4>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPreviewPublicDrill({
                    ...publicDraft,
                    createdBy: 'preview',
                    _isCloudSynced: false
                  })
                }
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] whitespace-nowrap flex items-center gap-1.5 cursor-pointer hover:border-[#0F4C45]"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Player</span>
              </button>

              <button
                type="button"
                onClick={() => setPublicDraft(null)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs font-semibold text-[#566664] dark:text-[#96B0AC] hover:text-rose-600 whitespace-nowrap cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Exam Set Title
              </span>
              <input
                type="text"
                value={publicDraft.title}
                onChange={(e) => setPublicDraft({ ...publicDraft, title: e.target.value })}
                maxLength={200}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-sm font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Module
              </span>
              <select
                value={publicDraft.module}
                onChange={(e) =>
                  setPublicDraft({
                    ...publicDraft,
                    module: e.target.value as VerifiedModule
                  })
                }
                className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
              >
                <option value="reading">Reading</option>
                <option value="listening">Listening</option>
                <option value="writing">Writing</option>
                <option value="speaking">Speaking</option>
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Exam Track
              </span>
              <select
                value={publicDraft.examTrack}
                onChange={(e) =>
                  setPublicDraft({
                    ...publicDraft,
                    examTrack: e.target.value as VerifiedExamTrack
                  })
                }
                className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
              >
                <option value="Academic">Academic</option>
                <option value="General Training">General Training</option>
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Topic Domain
              </span>
              <input
                type="text"
                value={publicDraft.topic}
                onChange={(e) => setPublicDraft({ ...publicDraft, topic: e.target.value })}
                maxLength={100}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Target Band
              </span>
              <select
                value={publicDraft.targetBand}
                onChange={(e) =>
                  setPublicDraft({ ...publicDraft, targetBand: Number(e.target.value) })
                }
                className="w-full min-w-0 max-w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-base sm:text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1]"
              >
                {[6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0].map((b) => (
                  <option key={b} value={b}>
                    Band {b.toFixed(1)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Suggested Minutes
              </span>
              <input
                type="number"
                min={1}
                max={180}
                value={publicDraft.suggestedMinutes ?? 20}
                onChange={(e) =>
                  setPublicDraft({
                    ...publicDraft,
                    suggestedMinutes: Math.max(1, Math.min(180, Number(e.target.value) || 20))
                  })
                }
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs sm:text-sm font-mono text-[#0E1F1E] dark:text-[#EEF3F1]"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Question Type Summary
              </span>
              <input
                type="text"
                value={publicDraft.questionType}
                onChange={(e) => setPublicDraft({ ...publicDraft, questionType: e.target.value })}
                maxLength={120}
                className="w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1716] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
              />
            </div>
          </div>

          {publicDraft.passageOrScript && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Passage / Transcript Preview ({publicDraft.passageOrScript.length.toLocaleString()} chars)
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA] dark:border-[#1E3330] text-xs text-[#566664] dark:text-[#96B0AC] max-h-36 overflow-y-auto whitespace-pre-line leading-relaxed">
                {publicDraft.passageOrScript.slice(0, 1200)}
                {publicDraft.passageOrScript.length > 1200 ? '…' : ''}
              </div>
            </div>
          )}

          {publicDraft.questions && publicDraft.questions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Extracted Questions ({publicDraft.questions.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {publicDraft.questions.map((q) => (
                  <div
                    key={q.number}
                    className="p-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1716] border border-[#D3DDDA]/70 dark:border-[#1E3330] text-xs space-y-0.5"
                  >
                    <div className="font-mono text-[10px] uppercase text-[#0F4C45] dark:text-[#7CD4C4] font-bold">
                      Q{q.number} · {q.type} · Ans: {q.correctAnswer}
                    </div>
                    <div className="text-[#0E1F1E] dark:text-[#EEF3F1] line-clamp-2">
                      {q.prompt}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#D3DDDA] dark:border-[#1E3330]">
            <span className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Publishes immediately into the shared Verified Bank &amp; Mock Tests public sets.
            </span>

            <button
              type="button"
              disabled={isPublishing}
              onClick={handlePublishPublicDraft}
              className="min-h-[46px] w-full justify-center px-4 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#E0951B] text-[#0E1F1E] text-xs sm:w-auto sm:px-5 sm:text-sm font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
            >
              {isPublishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : (
                <>
                  <Globe className="w-4 h-4" />
                  <span>Publish to Public Question Bank &amp; Mock Tests</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Private Saved PDF Tests List */}
      {(publishMode === 'private' || savedExams.length > 0) && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              Your Private Device-Only PDF Tests ({savedExams.length})
            </h4>
            <span className="text-[11px] font-mono text-[#566664] dark:text-[#96B0AC]">
              Stored only on this device
            </span>
          </div>

          {savedExams.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-center space-y-2">
              <FileText className="w-9 h-9 text-[#566664]/50 mx-auto" />
              <div className="text-sm font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                No private PDF tests converted yet
              </div>
              <p className="text-xs text-[#566664] dark:text-[#96B0AC] max-w-md mx-auto">
                Switch to Private mode above if you want a personal study excerpt saved only on this browser.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {savedExams.map((exam) => (
                <div
                  key={exam.id}
                  className="p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#566664] dark:text-[#96B0AC]">
                      <span className="uppercase font-bold text-[#0F4C45] dark:text-[#7CD4C4]">
                        {exam.module} · {exam.pageRangeLabel}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {exam.suggestedMinutes}m
                      </span>
                    </div>
                    <h5 className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] line-clamp-2">
                      {exam.title}
                    </h5>
                    <div className="text-[11px] text-[#566664] dark:text-[#96B0AC] truncate">
                      Source: {exam.sourceFileName} · {exam.questions.length} interactive questions
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#D3DDDA]/60 dark:border-[#1E3330]">
                    <button
                      type="button"
                      onClick={() => setActiveExam(exam)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0D3833] text-white text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Open CD Exam Mock Test</span>
                    </button>

                    {confirmDeleteId === exam.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteExam(exam.id)}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#D3DDDA] text-[11px] text-[#566664] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(exam.id)}
                        className="min-h-[44px] px-2.5 py-2 rounded-xl text-[#566664] hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                        title="Delete private PDF test"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
