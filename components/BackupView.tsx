'use client';

import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DatabaseBackup, Download, FileSpreadsheet, FileText, LoaderCircle, Upload } from 'lucide-react';
import { applyImport, buildPayload, collectBackup, exportFileName, parseCsvBackup, parsePayload, previewImport, recordsToCsv, type ImportMode, type ParsedFile } from '@/lib/backup';
import { asset } from '@/lib/basePath';
import { decodeText } from '@/lib/csv';
import { useToday } from '@/lib/hooks';
import { daysBetween, toDateStr } from '@/lib/srs';
import { db } from '@/storage/db';
import { setSetting, useSettings } from '@/storage/settings';
import { Card, Heading, Notice, btn } from './ui';

function download(data: BlobPart, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function BackupView() {
  return <>
    <Heading icon={<DatabaseBackup size={19} />} title="백업" subtitle="CSV·PDF로 내보내고, 내보낸 파일로 단어와 학습 기록을 그대로 복원해요." />
    <div className="space-y-4">
      <ExportCard />
      <ImportCard />
    </div>
  </>;
}

function ExportCard() {
  const settings = useSettings();
  const today = useToday();
  const count = useLiveQuery(() => db.words.count(), [], 0);
  const [withExamples, setWithExamples] = useState(true);
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const lastExport = settings?.lastExportAt ? daysBetween(toDateStr(settings.lastExportAt), today) : null;

  const exportCsv = async () => {
    setBusy('csv'); setMessage(null);
    try {
      const fileName = exportFileName('csv');
      download(recordsToCsv((await collectBackup()).records), fileName, 'text/csv;charset=utf-8');
      await setSetting('lastExportAt', Date.now());
      setMessage({ tone: 'success', text: `${fileName}을(를) 내보냈어요.` });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: 'CSV를 만들지 못했어요.' });
    } finally { setBusy(null); }
  };

  const exportPdf = async () => {
    setBusy('pdf'); setMessage(null);
    try {
      const [{ buildPdf }, fontResponse, backup] = await Promise.all([
        import('@/lib/pdf'),
        fetch(asset('/fonts/NotoSansKR-Regular-subset.ttf')),
        collectBackup()
      ]);
      if (!fontResponse.ok) throw new Error(`font ${fontResponse.status}`);
      const pdf = await buildPdf(buildPayload(backup.records, backup.folders), await fontResponse.arrayBuffer(), { includeExamples: withExamples });
      const fileName = exportFileName('pdf');
      download(pdf as BlobPart, fileName, 'application/pdf');
      await setSetting('lastExportAt', Date.now());
      setMessage({ tone: 'success', text: `${fileName}을(를) 내보냈어요.` });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: 'PDF를 만들지 못했어요. 인터넷 연결(처음 한 번 글꼴을 내려받아요)을 확인한 뒤 다시 시도해 주세요.' });
    } finally { setBusy(null); }
  };

  return <Card>
    <h2 className="mb-1 flex items-center gap-2 text-sm font-bold"><Download size={16} className="text-indigo-600" /> 내보내기</h2>
    <p className="mb-4 text-[11px] leading-relaxed text-slate-400">
      단어 {count}개 · {lastExport === null ? '아직 내보낸 적이 없어요' : lastExport === 0 ? '오늘 내보냈어요' : `마지막 내보내기 ${lastExport}일 전`}.
      브라우저 데이터를 지우면 학습 기록도 사라지니 주기적으로 백업해 두세요.
    </p>
    <div className="grid gap-3 md:grid-cols-2">
      <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center gap-2 text-[13px] font-bold"><FileSpreadsheet size={16} className="text-emerald-600" /> CSV</div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">엑셀에서 바로 열려요(한글 깨짐 없음). 단어·학습 횟수·오답 횟수·복습 일정·예문이 모두 들어가요.</p>
        <button onClick={exportCsv} disabled={!count || busy !== null} className={`${btn.primary} mt-3`}>{busy === 'csv' ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />} CSV 내보내기</button>
      </div>
      <div className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center gap-2 text-[13px] font-bold"><FileText size={16} className="text-rose-600" /> PDF</div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">인쇄하기 좋은 표와 함께 복원용 데이터가 파일 안에 들어 있어 다시 불러올 수 있어요.</p>
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={withExamples} onChange={event => setWithExamples(event.target.checked)} className="accent-indigo-600" /> 표에 예문 포함</label>
        <button onClick={exportPdf} disabled={!count || busy !== null} className={`${btn.primary} mt-3`}>{busy === 'pdf' ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />} PDF 내보내기</button>
      </div>
    </div>
    {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
  </Card>;
}

interface Preview {
  fileName: string;
  parsed: ParsedFile;
  newCount: number;
  existingCount: number;
  newFolders: string[];
  encoding?: 'utf-8' | 'euc-kr';
}

function ImportCard() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null); setPreview(null); setMode('merge'); setBusy(true);
    try {
      const name = file.name.toLowerCase();
      const bytes = new Uint8Array(await file.arrayBuffer());
      let parsed: ParsedFile | null;
      let encoding: Preview['encoding'];
      if (name.endsWith('.pdf')) {
        const { readPdfPayload } = await import('@/lib/pdf');
        let payload: unknown = null;
        try { payload = await readPdfPayload(bytes); } catch { payload = null; }
        parsed = parsePayload(payload);
        if (!parsed) { setMessage({ tone: 'error', text: '이 앱에서 내보낸 PDF만 불러올 수 있어요.' }); return; }
      } else if (name.endsWith('.csv')) {
        const decoded = decodeText(bytes);
        encoding = decoded.encoding;
        parsed = parseCsvBackup(decoded.text);
      } else {
        setMessage({ tone: 'error', text: 'CSV 또는 PDF 파일만 불러올 수 있어요.' });
        return;
      }
      const counts = await previewImport(parsed);
      setPreview({ fileName: file.name, parsed, newCount: counts.newCount, existingCount: counts.existingCount, newFolders: counts.newFolders, encoding });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: '파일을 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.' });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const apply = async () => {
    if (!preview) return;
    if (mode === 'overwrite') {
      const current = await db.words.count();
      if (!window.confirm(`정말 덮어쓸까요?\n현재 단어장과 단어 ${current}개, 예문·테스트 기록을 모두 지우고 파일 내용(${preview.parsed.records.length}개)으로 바꿔요. 되돌릴 수 없어요.`)) return;
    }
    setBusy(true);
    try {
      const result = await applyImport(preview.parsed, mode);
      setMessage({ tone: 'success', text: `불러오기 완료: 새 단어 ${result.added}개 추가, 기존 단어 ${result.merged}개 합침, 예문 ${result.examplesAdded}개 추가${result.foldersAdded ? `, 단어장 ${result.foldersAdded}개 생성` : ''}.${preview.parsed.issues.length ? ` 오류 ${preview.parsed.issues.length}${preview.parsed.unit}은 건너뛰었어요.` : ''}` });
      setPreview(null);
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: '불러오는 중 문제가 생겨 아무것도 바꾸지 않았어요. 다시 시도해 주세요.' });
    } finally { setBusy(false); }
  };

  const issues = preview?.parsed.issues ?? [];

  return <Card>
    <h2 className="mb-1 flex items-center gap-2 text-sm font-bold"><Upload size={16} className="text-indigo-600" /> 불러오기</h2>
    <p className="mb-4 text-[11px] leading-relaxed text-slate-400">이 앱에서 내보낸 CSV·PDF를 넣으면 단어, 학습·오답 횟수, 복습 일정, 예문까지 복원돼요. word, meaning 두 열만 있는 CSV 단어 목록도 새 단어로 추가할 수 있어요(UTF-8·EUC-KR).</p>
    <input ref={inputRef} type="file" accept=".csv,.pdf,text/csv,application/pdf" className="hidden" onChange={event => readFile(event.target.files?.[0])} aria-label="불러올 파일" />
    <button onClick={() => inputRef.current?.click()} disabled={busy} className={btn.secondary}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />} 파일 선택 (.csv / .pdf)</button>

    {preview && <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
      <div className="text-xs font-bold text-slate-700">{preview.fileName}{preview.encoding === 'euc-kr' && <span className="ml-2 font-medium text-slate-400">(EUC-KR로 읽음)</span>}{preview.parsed.kind === 'simple' && <span className="ml-2 font-medium text-slate-400">(단순 단어 목록)</span>}</div>
      <p className="mt-2 text-sm font-semibold">새 단어 <b className="text-indigo-700">{preview.newCount}</b>개, 기존 단어 <b className="text-indigo-700">{preview.existingCount}</b>개, 오류 <b className={issues.length ? 'text-rose-600' : ''}>{issues.length}</b>{preview.parsed.unit}</p>
      {mode === 'merge' && preview.newFolders.length > 0 && <p className="mt-1 text-xs text-slate-500">새 단어장 {preview.newFolders.length}개가 만들어져요: {preview.newFolders.slice(0, 8).join(', ')}{preview.newFolders.length > 8 ? ' …' : ''}</p>}
      {issues.length > 0 && <ul className="mt-2 max-h-32 overflow-auto rounded-lg bg-white p-2.5 text-[11px] leading-relaxed text-rose-700">
        {issues.slice(0, 50).map(issue => <li key={`${issue.line}-${issue.reason}`}>{preview.parsed.unit} {issue.line}: {issue.reason}</li>)}
        {issues.length > 50 && <li>… 외 {issues.length - 50}건</li>}
      </ul>}
      <fieldset className="mt-3 space-y-2">
        <legend className="mb-1 text-[11px] font-semibold text-slate-500">불러오기 방식</legend>
        <label className="flex items-start gap-2 text-xs"><input type="radio" name="import-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} className="mt-0.5 accent-indigo-600" />
          <span><b>합치기 (기본)</b> — 같은 단어는 지금 단어장에 그대로 두고, 횟수는 큰 값, 복습일은 더 이른 날로 합치고, 예문은 중복을 빼고 더해요. 새 단어는 파일에 적힌 단어장에 들어가요.</span></label>
        <label className="flex items-start gap-2 text-xs"><input type="radio" name="import-mode" checked={mode === 'overwrite'} onChange={() => setMode('overwrite')} className="mt-0.5 accent-rose-600" />
          <span><b className="text-rose-700">덮어쓰기</b> — 현재 단어장·단어·예문·테스트 기록을 모두 지우고 파일 내용으로 바꿔요.</span></label>
      </fieldset>
      <div className="mt-4 flex gap-2">
        <button onClick={apply} disabled={busy || !preview.parsed.records.length} className={mode === 'overwrite' ? `${btn.primary} bg-rose-600 shadow-rose-200 hover:bg-rose-700` : btn.primary}>{busy && <LoaderCircle size={14} className="animate-spin" />}{mode === 'overwrite' ? '덮어쓰기' : '합치기'}</button>
        <button onClick={() => setPreview(null)} disabled={busy} className={btn.ghost}>취소</button>
      </div>
    </div>}
    {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
  </Card>;
}
