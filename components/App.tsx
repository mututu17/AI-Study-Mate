'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Brain, ChevronRight, DatabaseBackup, House, ListChecks, LogIn, Settings as SettingsIcon } from 'lucide-react';
import { useHashView, type View } from '@/lib/hooks';
import { requestPersistentStorage } from '@/storage/db';
import { getSettings, setSetting } from '@/storage/settings';
import { NavContext, type Nav, type TestMode } from './nav';
import { SoonBadge } from './ui';
import HomeView from './HomeView';
import WordsView from './WordsView';
import TestView, { type TestRun } from './TestView';
import BackupView from './BackupView';
import SettingsView from './SettingsView';

const NAV: { id: View; label: string; icon: typeof House }[] = [
  { id: 'home', label: '홈', icon: House },
  { id: 'words', label: '단어장', icon: BookOpen },
  { id: 'test', label: '테스트', icon: ListChecks },
  { id: 'backup', label: '백업', icon: DatabaseBackup },
  { id: 'settings', label: '설정', icon: SettingsIcon }
];

export default function App() {
  const [view, navigate] = useHashView();
  const [testRequest, setTestRequest] = useState<{ mode: TestMode; at: number } | null>(null);
  // 진행 중인 회차는 다른 화면에 다녀와도 이어서 풀 수 있도록 여기서 보관한다.
  const [run, setRun] = useState<TestRun | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const settings = await getSettings();
      if (!settings.persistRequested) {
        await requestPersistentStorage();
        await setSetting('persistRequested', true);
      }
    })();
  }, []);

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
          {NAV.map(item => <button key={item.id} onClick={() => navigate(item.id)} aria-current={view === item.id ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition ${view === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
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
          <div className="flex items-center gap-2 text-xs text-slate-400"><span className="font-semibold text-slate-600">내 단어장</span><ChevronRight size={14} /><span className="text-indigo-600">{NAV.find(item => item.id === view)?.label}</span></div>
          <button disabled title="로그인은 준비 중인 기능입니다" className="flex cursor-not-allowed items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-400 lg:hidden"><LogIn size={13} /> 로그인 준비 중</button>
        </header>
        <div className="mx-auto max-w-[1000px] px-5 py-8 pb-28 md:px-10 md:py-10">
          {view === 'home' && <HomeView />}
          {view === 'words' && <WordsView />}
          {view === 'test' && <TestView run={run} setRun={setRun} request={testRequest} />}
          {view === 'backup' && <BackupView />}
          {view === 'settings' && <SettingsView />}
        </div>
        <nav className="fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 gap-0.5 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-xl backdrop-blur lg:hidden">
          {NAV.map(item => <button key={item.id} onClick={() => navigate(item.id)} className={`flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-semibold ${view === item.id ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}><item.icon size={16} />{item.label}</button>)}
        </nav>
      </main>
    </div>
  </NavContext.Provider>;
}
