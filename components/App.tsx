'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRightLeft, BellRing, BookOpen, Brain, ChevronRight, DatabaseBackup, House, ListChecks, LogIn, Settings as SettingsIcon, X } from 'lucide-react';
import { useHashView, useToday, type View } from '@/lib/hooks';
import { registerServiceWorker, setAppBadge, showNotification } from '@/lib/notify';
import { daysBetween, toDateStr, todayStr } from '@/lib/srs';
import { requestPersistentStorage } from '@/storage/db';
import { getSettings, setSetting, useSettings } from '@/storage/settings';
import { getDueWords } from '@/storage/words';
import { NavContext, type Nav, type TestMode } from './nav';
import ReminderModal, { type Reminder } from './ReminderModal';
import { SoonBadge } from './ui';
import HomeView from './HomeView';
import WordsView from './WordsView';
import TestView, { type TestRun } from './TestView';
import BackupView from './BackupView';
import SettingsView from './SettingsView';
import StudyView from './StudyView';
import ParaphraseView from './ParaphraseView';
import type { ParaphraseRun } from './ParaphraseQuiz';

const NAV: { id: Exclude<View, 'study'>; label: string; icon: typeof House }[] = [
  { id: 'home', label: '홈', icon: House },
  { id: 'words', label: '단어장', icon: BookOpen },
  { id: 'test', label: '테스트', icon: ListChecks },
  { id: 'paraphrase', label: '패러프레이징', icon: ArrowRightLeft },
  { id: 'backup', label: '백업', icon: DatabaseBackup },
  { id: 'settings', label: '설정', icon: SettingsIcon }
];

const BASE_TITLE = 'AI Study Mate — 영단어 학습';
/** 탭이 열려 있는 동안 복습 알림을 확인하는 간격 (30~60분 사이) */
const NOTIFY_INTERVAL_MS = 45 * 60 * 1000;

export default function App() {
  const [route, navigate] = useHashView();
  const view = route.view;
  // 암기 모드는 단어장 메뉴 아래에 있다.
  const navView = view === 'study' ? 'words' : view;
  const [testRequest, setTestRequest] = useState<{ mode: TestMode; at: number } | null>(null);
  // 진행 중인 회차는 다른 화면에 다녀와도 이어서 풀 수 있도록 여기서 보관한다.
  const [run, setRun] = useState<TestRun | null>(null);
  const [paraphraseRun, setParaphraseRun] = useState<ParaphraseRun | null>(null);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [bannerHidden, setBannerHidden] = useState(false);
  const settings = useSettings();
  const today = useToday();
  const useToeic = settings?.useToeicWords ?? false;
  const due = useLiveQuery(() => getDueWords(today, useToeic).then(words => words.length), [today, useToeic], 0);
  const started = useRef(false);

  // 접속할 때 한 번: 영구 저장 요청(첫 실행), 마지막 접속 시각 갱신, 복습 모달(하루 한 번)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    registerServiceWorker();
    void (async () => {
      const current = await getSettings();
      if (!current.persistRequested) {
        await requestPersistentStorage();
        await setSetting('persistRequested', true);
      }
      const day = todayStr();
      await setSetting('lastVisitAt', Date.now());
      const dueCount = (await getDueWords(day, current.useToeicWords)).length;
      if (dueCount > 0 && current.lastReminderDate !== day) {
        await setSetting('lastReminderDate', day);
        setReminder({ count: dueCount, daysAway: current.lastVisitAt ? daysBetween(toDateStr(current.lastVisitAt), day) : 0 });
      }
    })();
  }, []);

  // 탭 제목과 앱 아이콘 배지에 복습 수 표시
  useEffect(() => {
    document.title = due > 0 ? `(${due}) 단어 복습 · ${BASE_TITLE}` : BASE_TITLE;
    setAppBadge(due);
  }, [due]);

  // 브라우저 알림(선택): 탭이 열려 있는 동안 주기적으로 확인해, 다른 창을 보고 있을 때 알린다.
  const notifyEnabled = settings?.notifyEnabled ?? false;
  useEffect(() => {
    if (!notifyEnabled) return;
    const timer = window.setInterval(async () => {
      if (!document.hidden && document.hasFocus()) return;
      const current = await getSettings();
      const count = (await getDueWords(todayStr(), current.useToeicWords)).length;
      if (count > 0) await showNotification('단어 복습 시간이에요', `복습할 단어 ${count}개가 기다리고 있어요.`);
    }, NOTIFY_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [notifyEnabled]);

  const nav = useMemo<Nav>(() => ({
    navigate,
    startTest: mode => { setTestRequest({ mode, at: Date.now() }); navigate('test'); }
  }), [navigate]);

  return <NavContext.Provider value={nav}>
    <div className="min-h-screen bg-[#f7f8fc] text-[#202438]">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[240px] flex-col border-r border-[#eceef4] bg-white px-5 py-7 lg:flex">
        <div className="mb-10 flex items-center gap-3 px-2">
          <div className="grid h-10 w-10 place-items-center rounded-[14px] bg-indigo-600 text-white shadow-lg shadow-indigo-200"><Brain size={22} /></div>
          <div><div className="text-[17px] font-extrabold tracking-tight">study mate<span className="text-indigo-600">.</span></div><div className="text-[10px] font-semibold tracking-[.16em] text-slate-400">VOCABULARY</div></div>
        </div>
        <nav className="space-y-1">
          {NAV.map(item => <button key={item.id} onClick={() => navigate(item.id)} aria-current={navView === item.id ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition ${navView === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
            <item.icon size={18} />{item.label}
          </button>)}
        </nav>
        <div className="mt-auto rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600"><LogIn size={15} /> 로그인·동기화 <SoonBadge /></div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">지금은 이 브라우저에만 저장돼요. 로그인과 기기 간 동기화는 추후 제공됩니다.</p>
          <button disabled title="준비 중인 기능입니다" className="mt-3 w-full cursor-not-allowed rounded-lg border border-slate-200 bg-white py-2 text-[11px] font-semibold text-slate-400">로그인 (준비 중)</button>
        </div>
      </aside>

      <main className="min-h-screen lg:ml-[240px]">
        <header className="sticky top-0 z-10 flex h-[62px] items-center justify-between border-b border-[#eceef4] bg-white/90 px-5 backdrop-blur md:px-10">
          <div className="flex items-center gap-2 text-xs text-slate-400"><span className="font-semibold text-slate-600">내 단어장</span><ChevronRight size={14} /><span className={view === 'study' ? '' : 'text-indigo-600'}>{NAV.find(item => item.id === navView)?.label}</span>{view === 'study' && <><ChevronRight size={14} /><span className="text-indigo-600">암기 모드</span></>}</div>
          <button disabled title="로그인은 준비 중인 기능입니다" className="flex cursor-not-allowed items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-400 lg:hidden"><LogIn size={13} /> 로그인 준비 중</button>
        </header>
        {due > 0 && !bannerHidden && view !== 'test' && view !== 'study' && !(view === 'paraphrase' && paraphraseRun) && <div role="status" className="flex items-center gap-3 border-b border-indigo-100 bg-indigo-50 px-5 py-2.5 text-xs text-indigo-800 md:px-10">
          <BellRing size={15} className="shrink-0" />
          <span className="font-semibold">복습할 단어 {due}개가 기다리고 있어요</span>
          <button onClick={() => nav.startTest('review')} className="ml-auto shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700">지금 복습하기</button>
          <button onClick={() => setBannerHidden(true)} aria-label="배너 닫기" className="shrink-0 rounded p-1 text-indigo-400 hover:bg-indigo-100"><X size={14} /></button>
        </div>}
        <div className="mx-auto max-w-[1000px] px-5 py-8 pb-28 md:px-10 md:py-10">
          {view === 'home' && <HomeView />}
          {view === 'words' && <WordsView folderId={route.param} />}
          {view === 'study' && <StudyView folderId={route.param} />}
          {view === 'test' && <TestView run={run} setRun={setRun} request={testRequest} />}
          {view === 'paraphrase' && <ParaphraseView setId={route.param} run={paraphraseRun} setRun={setParaphraseRun} />}
          {view === 'backup' && <BackupView />}
          {view === 'settings' && <SettingsView />}
        </div>
        <nav className="fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 gap-0.5 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-xl backdrop-blur lg:hidden">
          {NAV.map(item => <button key={item.id} onClick={() => navigate(item.id)} className={`flex min-w-[48px] flex-col items-center gap-0.5 whitespace-nowrap rounded-xl px-1.5 py-1.5 text-[10px] font-semibold ${navView === item.id ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}><item.icon size={16} />{item.label}</button>)}
        </nav>
      </main>
      {reminder && <ReminderModal reminder={reminder} onClose={() => setReminder(null)} onReview={() => { setReminder(null); nav.startTest('review'); }} />}
    </div>
  </NavContext.Provider>;
}
