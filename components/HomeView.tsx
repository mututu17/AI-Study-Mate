'use client';

import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, ArrowRightLeft, BookOpen, CalendarClock, DatabaseBackup, Flame, House, Library, Play, Plus } from 'lucide-react';
import { useToday } from '@/lib/hooks';
import { MIN_WORDS_FOR_TEST } from '@/lib/quiz';
import { daysBetween, isDue, isWeak, studyStreak, toDateStr, wrongRate } from '@/lib/srs';
import { db } from '@/storage/db';
import { studyDays } from '@/storage/sessions';
import { useSettings } from '@/storage/settings';
import { useNav } from './nav';
import { Card, Heading, SoonBadge, Stat, WordStats, btn } from './ui';

export default function HomeView() {
  const today = useToday();
  const settings = useSettings();
  const { navigate, startTest } = useNav();
  const words = useLiveQuery(() => db.words.toArray(), []);
  const sessions = useLiveQuery(() => db.sessions.toArray(), []);
  const useToeic = settings?.useToeicWords ?? false;

  const summary = useMemo(() => {
    const all = words ?? [];
    const testable = all.filter(word => useToeic || word.source !== 'toeic');
    return {
      total: all.length,
      testable: testable.length,
      due: testable.filter(word => isDue(word, today)).length,
      weak: all.filter(isWeak),
      streak: studyStreak(studyDays(sessions ?? []), today)
    };
  }, [words, sessions, today, useToeic]);

  const weakTop = [...summary.weak].sort((a, b) => wrongRate(b) - wrongRate(a) || b.wrongCount - a.wrongCount).slice(0, 5);
  const exportDays = settings?.lastExportAt ? daysBetween(toDateStr(settings.lastExportAt), today) : null;
  const canTest = summary.testable >= MIN_WORDS_FOR_TEST;

  return <>
    <Heading icon={<House size={19} />} title="오늘도 단어 한 걸음" subtitle="등록한 단어로 객관식 테스트를 반복하고, 잊을 때쯤 다시 복습해요." />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat icon={<BookOpen size={18} />} label="전체 단어" value={`${summary.total}개`} color="indigo" />
      <Stat icon={<CalendarClock size={18} />} label="오늘 복습할 단어" value={`${summary.due}개`} color="emerald" />
      <Stat icon={<AlertTriangle size={18} />} label="취약 단어 (오답률 50%↑)" value={`${summary.weak.length}개`} color="orange" />
      <Stat icon={<Flame size={18} />} label="연속 학습일" value={`${summary.streak}일`} color="rose" />
    </div>

    <div className="mt-5 grid gap-4 md:grid-cols-[1.3fr_1fr]">
      <Card>
        <h2 className="text-sm font-bold">바로 시작하기</h2>
        <p className="mt-1 text-xs text-slate-400">{canTest ? `출제 대상 ${summary.testable}개 단어에서 매번 새로 섞어 출제해요.` : `단어를 ${MIN_WORDS_FOR_TEST}개 이상 등록하면 테스트를 시작할 수 있어요. (지금 ${summary.testable}개)`}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {summary.due > 0 && <button onClick={() => startTest('review')} disabled={!canTest} className={btn.primary}><CalendarClock size={15} /> 오늘 복습 {summary.due}개</button>}
          <button onClick={() => startTest('normal')} disabled={!canTest} className={summary.due > 0 ? btn.secondary : btn.primary}><Play size={15} /> 테스트 시작</button>
          <button onClick={() => navigate('words')} className={btn.secondary}><Plus size={15} /> 단어 추가</button>
          <button onClick={() => navigate('paraphrase')} className={btn.secondary}><ArrowRightLeft size={15} /> 패러프레이징 퀴즈</button>
        </div>
      </Card>
      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><DatabaseBackup size={16} className="text-indigo-600" /> 백업</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          {exportDays === null ? '아직 내보낸 적이 없어요.' : exportDays === 0 ? '오늘 내보냈어요.' : `마지막 내보내기 ${exportDays}일 전`}
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">브라우저 데이터를 지우면 학습 기록도 사라져요. 주기적으로 CSV·PDF로 내보내 두세요.</p>
        <button onClick={() => navigate('backup')} className={`${(exportDays === null || exportDays >= 7) && summary.total > 0 ? btn.primary : btn.secondary} mt-3`}>지금 백업하기</button>
      </Card>
    </div>

    <div className="mt-4 grid gap-4 md:grid-cols-[1.3fr_1fr]">
      <Card>
        <h2 className="text-sm font-bold">취약 단어</h2>
        {!weakTop.length ? <p className="py-5 text-center text-xs text-slate-400">아직 취약 단어가 없어요.</p> :
          <ul className="mt-2 divide-y divide-slate-100">
            {weakTop.map(word => <li key={word.id} className="py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2"><b className="text-sm">{word.word}</b><span className="text-xs text-slate-500">{word.meaning}</span></div>
              <WordStats word={word} />
            </li>)}
          </ul>}
      </Card>
      <Card className="border-dashed bg-slate-50/60">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-600"><Library size={16} /> 기본 토익 단어 1,000개 <SoonBadge /></h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">로그인·DB 기능과 함께 제공될 예정이에요. 제공되면 내 단어와 함께 테스트에 출제할 수 있어요.</p>
        <button disabled title="준비 중인 기능입니다" className={`${btn.secondary} mt-3`}>토익 단어 불러오기 (준비 중)</button>
      </Card>
    </div>
  </>;
}
