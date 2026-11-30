'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Brain, Bookmark, Check, ChevronLeft, ChevronRight, Clock3, FileText, History, Lightbulb, LoaderCircle, Plus, RotateCcw, Sparkles, Trash2, Trophy, Upload, X } from 'lucide-react';

type Question = { question: string; choices: string[]; answer: number; explanation: string; type: 'multiple' | 'ox' };
type Session = { id: string; date: string; title: string; score: number; total: number; questions: Question[]; answers: number[]; wrong: number[] };
type Page = 'create' | 'history' | 'wrong';

export default function Home() {
  const [page, setPage] = useState<Page>('create');
  const [material, setMaterial] = useState('');
  const [count, setCount] = useState(5);
  const [type, setType] = useState('mixed');
  const [difficulty, setDifficulty] = useState('normal');
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [history, setHistory] = useState<Session[]>([]);
  const [wrongIds, setWrongIds] = useState<string[]>([]);
  const [showExplanation, setShowExplanation] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('study-history') || '[]') as (Session & { demo?: boolean })[];
      const removedIds = stored.filter(item => item.demo || item.title === '예시 학습 자료').map(item => item.id);
      const cleanHistory = stored.filter(item => !item.demo && item.title !== '예시 학습 자료').map(({ demo: _legacyDemo, ...item }) => item);
      const storedWrong = JSON.parse(localStorage.getItem('study-wrong') || '[]') as string[];
      const cleanWrong = storedWrong.filter(key => !removedIds.some(id => key.startsWith(`${id}-`)));
      setHistory(cleanHistory);
      setWrongIds(cleanWrong);
      if (removedIds.length) {
        localStorage.setItem('study-history', JSON.stringify(cleanHistory));
        localStorage.setItem('study-wrong', JSON.stringify(cleanWrong));
      }
    } catch { setHistory([]); setWrongIds([]); }
  }, []);

  const saveHistory = (value: Session[]) => {
    setHistory(value);
    localStorage.setItem('study-history', JSON.stringify(value));
  };
  const wrongQuestions = useMemo(() => history.flatMap(item => item.questions
    .map((question, index) => ({ ...question, key: `${item.id}-${index}`, title: item.title, date: item.date }))
    .filter(question => wrongIds.includes(question.key))), [history, wrongIds]);

  const resetQuiz = () => { setSession(null); setStep(0); setAnswers([]); setSelected(null); setShowExplanation(false); };
  const generate = async () => {
    setError('');
    if (material.trim().length < 30) { setError('학습 자료를 30자 이상 입력해 주세요.'); return; }
    setLoading(true);
    try {
      const response = await fetch('/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ material, count, type, difficulty }), signal: AbortSignal.timeout(50_000)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '문제를 생성하지 못했습니다.');
      if (!Array.isArray(data.questions) || data.questions.length !== count) throw new Error('Gemini 응답에 문제가 있습니다. 다시 시도해 주세요.');
      setSession({ id: crypto.randomUUID(), date: new Date().toISOString(), title: fileName || material.trim().slice(0, 30) + (material.trim().length > 30 ? '…' : ''), score: 0, total: data.questions.length, questions: data.questions, answers: [], wrong: [] });
      setStep(0); setSelected(null); setAnswers([]); setShowExplanation(false);
    } catch (cause) {
      setError(cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError')
        ? '응답 대기 시간이 길어 요청을 종료했습니다. 문제 수를 줄이거나 잠시 후 다시 시도해 주세요.'
        : cause instanceof Error ? cause.message : '문제 생성 중 오류가 발생했습니다.');
    } finally { setLoading(false); }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.txt')) { setError('TXT 파일만 업로드할 수 있습니다.'); return; }
    try { setMaterial(await file.text()); setFileName(file.name); setError(''); }
    catch { setError('파일을 읽지 못했습니다.'); }
  };
  const answerQuestion = () => {
    if (selected === null) return;
    setAnswers(previous => [...previous, selected]);
    setShowExplanation(true);
  };
  const nextQuestion = () => {
    if (!session) return;
    if (step + 1 < session.questions.length) { setStep(step + 1); setSelected(null); setShowExplanation(false); return; }
    const score = answers.reduce((total, answer, index) => total + (answer === session.questions[index].answer ? 1 : 0), 0);
    const finished: Session = { ...session, score, answers, wrong: answers.flatMap((answer, index) => answer === session.questions[index].answer ? [] : [index]) };
    saveHistory([finished, ...history].slice(0, 100));
    const misses = finished.wrong.map(index => `${finished.id}-${index}`);
    const merged = [...new Set([...wrongIds, ...misses])];
    setWrongIds(merged);
    localStorage.setItem('study-wrong', JSON.stringify(merged));
    setSession(finished); setStep(session.questions.length); setShowExplanation(false);
  };

  const nav: { id: Page; label: string; icon: typeof Plus }[] = [
    { id: 'create', label: '문제 만들기', icon: Plus },
    { id: 'history', label: '학습 기록', icon: History },
    { id: 'wrong', label: '오답노트', icon: Bookmark }
  ];
  const changePage = (target: Page) => { setPage(target); resetQuiz(); setError(''); };

  return <div className="min-h-screen bg-[#f7f8fc] text-[#202438]">
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-[250px] flex-col border-r border-[#eceef4] bg-white px-5 py-7 lg:flex">
      <div className="mb-12 flex items-center gap-3 px-2"><div className="grid h-10 w-10 place-items-center rounded-[14px] bg-indigo-600 text-white shadow-lg shadow-indigo-200"><Brain size={22}/></div><div><div className="text-[17px] font-extrabold tracking-tight">study mate<span className="text-indigo-600">.</span></div><div className="text-[10px] font-semibold tracking-[.16em] text-slate-400">YOUR AI LEARNING PARTNER</div></div></div>
      <div className="mb-3 px-3 text-[10px] font-bold tracking-[.16em] text-slate-400">WORKSPACE</div>
      <nav className="space-y-1">{nav.map(item => <button key={item.id} onClick={() => changePage(item.id)} className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left text-[13px] font-semibold transition ${page === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}><item.icon size={18}/>{item.label}{item.id === 'wrong' && wrongQuestions.length > 0 && <span className="ml-auto rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] text-indigo-700">{wrongQuestions.length}</span>}</button>)}</nav>
      <div className="mt-auto rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-4 text-white"><div className="mb-3 grid h-9 w-9 place-items-center rounded-xl bg-white/15"><Sparkles size={18}/></div><p className="text-sm font-bold">매일 조금씩, 꾸준히</p><p className="mt-1 text-[11px] leading-relaxed text-indigo-100">내 학습 자료로 실력을 쌓아 보세요.</p><div className="mt-4 flex items-center gap-1 text-[10px] text-indigo-100"><Lightbulb size={12}/> 작게 시작해도 괜찮아요</div></div>
    </aside>

    <main className="min-h-screen lg:ml-[250px]">
      <header className="sticky top-0 z-10 flex h-[66px] items-center justify-between border-b border-[#eceef4] bg-white/90 px-5 backdrop-blur md:px-10"><div className="flex items-center gap-2 text-xs text-slate-400"><span className="font-semibold text-slate-600">내 학습 공간</span><ChevronRight size={14}/><span className="text-indigo-600">{nav.find(item => item.id === page)?.label}</span></div><div className="flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700"><Sparkles size={13}/> Gemini Study Mate</div></header>
      <div className="mx-auto max-w-[1060px] px-5 py-8 pb-24 md:px-10 md:py-10">
        {page === 'create' && !session && <>
          <div className="mb-7"><div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-600"><Sparkles size={12}/> Personal study, powered by AI</div><h1 className="text-[28px] font-extrabold tracking-tight md:text-[34px]">오늘은 무엇을 공부할까요?</h1><p className="mt-2 text-sm text-slate-500">학습 자료를 입력하면 나만을 위한 퀴즈를 만들어 드려요.</p></div>
          <div className="grid gap-5 xl:grid-cols-[1fr_310px]">
            <section className="rounded-2xl border border-[#eaecf2] bg-white p-5 shadow-[0_3px_14px_rgba(35,42,80,.03)] md:p-7">
              <div className="mb-5 flex items-center justify-between"><div className="flex items-center gap-2.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><FileText size={18}/></div><div><h2 className="text-sm font-bold">학습 자료</h2><p className="mt-0.5 text-[11px] text-slate-400">텍스트를 붙여넣거나 TXT 파일을 올려주세요</p></div></div><span className="text-[11px] text-slate-400">{material.length.toLocaleString()}자</span></div>
              <textarea value={material} onChange={event => { setMaterial(event.target.value); setFileName(''); }} placeholder="강의 노트, 교과서 내용, 요약본 등을 입력해 주세요..." className="h-[230px] w-full resize-none rounded-xl border border-slate-200 bg-[#fbfcfe] p-4 text-[13px] leading-6 text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:ring-4 focus:ring-indigo-50"/>
              <div className="mt-3 flex items-center"><input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" onChange={event => upload(event.target.files?.[0])}/><button onClick={() => fileRef.current?.click()} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"><Upload size={15}/> TXT 파일 업로드</button></div>
              <div className="mt-7 border-t border-slate-100 pt-6"><h3 className="mb-4 text-xs font-bold text-slate-700">퀴즈 설정</h3><div className="grid gap-4 sm:grid-cols-3">
                <Setting label="문제 개수">{[5,10,20].map(value => <Option key={value} selected={count === value} onClick={() => setCount(value)}>{value}개</Option>)}</Setting>
                <Setting label="문제 유형">{[['multiple','객관식'],['ox','OX'],['mixed','혼합형']].map(([value,label]) => <Option key={value} selected={type === value} onClick={() => setType(value)}>{label}</Option>)}</Setting>
                <Setting label="난이도">{[['easy','쉬움'],['normal','보통'],['hard','어려움']].map(([value,label]) => <Option key={value} selected={difficulty === value} onClick={() => setDifficulty(value)}>{label}</Option>)}</Setting>
              </div></div>
              {error && <div role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-rose-700">{error}</div>}
              <button onClick={generate} disabled={loading} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-indigo-200 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70">{loading ? <><LoaderCircle size={17} className="animate-spin"/> Gemini가 문제를 만들고 있어요...</> : <><Sparkles size={17}/> {count}개 문제 생성하기 <ChevronRight size={16}/></>}</button>
            </section>
            <section className="space-y-4"><div className="rounded-2xl border border-[#eaecf2] bg-white p-5"><div className="mb-4 flex items-center gap-2"><div className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-amber-500"><Lightbulb size={17}/></div><h3 className="text-sm font-bold">이렇게 시작해 보세요</h3></div><ul className="space-y-3 text-xs leading-relaxed text-slate-500"><li><b className="mr-2 text-indigo-400">01</b>수업 노트나 시험 범위를 입력해요.</li><li><b className="mr-2 text-indigo-400">02</b>원하는 문제 수와 난이도를 선택해요.</li><li><b className="mr-2 text-indigo-400">03</b>문제를 풀고 해설로 복습해요.</li></ul></div><div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-5"><div className="flex items-center gap-2 text-indigo-700"><Lightbulb size={17}/><h3 className="text-sm font-bold">좋은 결과를 위한 팁</h3></div><p className="mt-3 text-xs leading-relaxed text-indigo-700/75">핵심 개념과 설명이 담긴 자료를 30자 이상 입력해 주세요.</p></div><div className="flex items-center gap-3 rounded-2xl border border-[#eaecf2] bg-white p-4"><div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><Clock3 size={19}/></div><div><div className="text-xs font-bold">내 학습 기록</div><div className="mt-1 text-[11px] text-slate-400">지금까지 {history.length}회 학습했어요</div></div><button onClick={() => changePage('history')} className="ml-auto text-xs font-semibold text-indigo-600">보기</button></div></section>
          </div>
        </>}

        {page === 'create' && session && <Quiz session={session} step={step} selected={selected} setSelected={setSelected} answers={answers} showExplanation={showExplanation} answer={answerQuestion} advance={nextQuestion} reset={resetQuiz}/>}
        {page === 'history' && <>
          <Heading icon={<History size={19}/>} title="학습 기록" subtitle="지금까지의 학습 여정을 확인해요."/>
          <div className="mb-5 grid gap-4 sm:grid-cols-3"><Stat icon={<BookOpen size={18}/>} label="총 학습" value={`${history.length}회`} color="indigo"/><Stat icon={<Trophy size={18}/>} label="평균 정답률" value={`${history.length ? Math.round(history.reduce((sum,item) => sum + item.score / item.total,0) / history.length * 100) : 0}%`} color="emerald"/><Stat icon={<Bookmark size={18}/>} label="저장한 오답" value={`${wrongQuestions.length}개`} color="amber"/></div>
          {history.length === 0 ? <Empty icon={<History size={24}/>} title="아직 학습 기록이 없어요" text="첫 퀴즈를 만들고 학습을 시작해 보세요." action={() => changePage('create')}/> : <div className="space-y-3">{history.map(item => <div key={item.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#eaecf2] bg-white p-5"><div className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><FileText size={19}/></div><div className="min-w-[180px] flex-1"><h3 className="text-sm font-bold">{item.title}</h3><p className="mt-1 text-[11px] text-slate-400">{new Date(item.date).toLocaleString('ko-KR')} · {item.total}문제</p></div><div className="min-w-[80px] text-right"><strong className="text-lg text-indigo-600">{Math.round(item.score / item.total * 100)}%</strong><div className="text-[10px] text-slate-400">{item.score}/{item.total} 정답</div></div></div>)}</div>}
        </>}
        {page === 'wrong' && <>
          <Heading icon={<Bookmark size={19}/>} title="오답노트" subtitle="틀린 문제를 다시 풀고 개념을 복습해요."/>
          <div className="mb-5 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 text-xs leading-relaxed text-indigo-700"><Lightbulb size={15} className="mr-2 inline"/>오답은 이 브라우저에 저장됩니다.</div>
          {wrongQuestions.length === 0 ? <Empty icon={<Check size={24}/>} title="오답이 아직 없어요" text="퀴즈를 풀면 틀린 문제가 여기에 모여요." action={() => changePage('create')}/> : <div className="space-y-4">{wrongQuestions.map((question,index) => <article key={question.key} className="rounded-2xl border border-[#eaecf2] bg-white p-5"><div className="mb-3 flex items-center justify-between"><span className="rounded-md bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-600">오답 {index+1}</span><span className="text-[10px] text-slate-400">{question.title} · {new Date(question.date).toLocaleDateString('ko-KR')}</span></div><h3 className="text-sm font-bold leading-relaxed">{question.question}</h3><div className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800"><strong>정답: {question.choices[question.answer]}</strong><p className="mt-1 leading-relaxed">{question.explanation}</p></div></article>)}<button onClick={() => { setWrongIds([]); localStorage.removeItem('study-wrong'); }} className="flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-rose-600"><Trash2 size={14}/> 오답노트 비우기</button></div>}
        </>}
      </div>
      <div className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 gap-1 rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-xl backdrop-blur lg:hidden">{nav.map(item => <button key={item.id} onClick={() => changePage(item.id)} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold ${page === item.id ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}><item.icon size={15}/>{item.label}</button>)}</div>
    </main>
  </div>;
}

function Option({children,selected,onClick}:{children:React.ReactNode;selected:boolean;onClick:()=>void}) { return <button onClick={onClick} className={`rounded-lg px-3 py-2 text-xs font-semibold ${selected ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>{children}</button>; }
function Setting({label,children}:{label:string;children:React.ReactNode}) { return <div><div className="mb-2 text-[10px] font-semibold text-slate-400">{label}</div><div className="flex gap-1.5">{children}</div></div>; }
function Heading({icon,title,subtitle}:{icon:React.ReactNode;title:string;subtitle:string}) { return <div className="mb-7"><div className="mb-2 flex items-center gap-2 text-indigo-600">{icon}<span className="text-[10px] font-bold uppercase tracking-widest">STUDY SPACE</span></div><h1 className="text-[30px] font-extrabold tracking-tight">{title}</h1><p className="mt-2 text-sm text-slate-500">{subtitle}</p></div>; }
function Stat({icon,label,value,color}:{icon:React.ReactNode;label:string;value:string;color:string}) { const colors:Record<string,string>={indigo:'bg-indigo-50 text-indigo-600',emerald:'bg-emerald-50 text-emerald-600',amber:'bg-amber-50 text-amber-600'}; return <div className="rounded-2xl border border-[#eaecf2] bg-white p-4"><div className={`mb-3 grid h-9 w-9 place-items-center rounded-xl ${colors[color]}`}>{icon}</div><div className="text-[11px] text-slate-400">{label}</div><div className="mt-1 text-xl font-extrabold">{value}</div></div>; }
function Empty({icon,title,text,action}:{icon:React.ReactNode;title:string;text:string;action:()=>void}) { return <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-indigo-500">{icon}</div><h3 className="text-sm font-bold">{title}</h3><p className="mt-2 text-xs text-slate-400">{text}</p><button onClick={action} className="mt-5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white">문제 만들기</button></div>; }

function Quiz({session,step,selected,setSelected,answers,showExplanation,answer,advance,reset}:{session:Session;step:number;selected:number|null;setSelected:(value:number|null)=>void;answers:number[];showExplanation:boolean;answer:()=>void;advance:()=>void;reset:()=>void}) {
  const complete = step >= session.questions.length;
  const current = session.questions[Math.min(step,session.questions.length-1)];
  const correct = showExplanation && selected === current.answer;
  const progress = Math.round(((step + (showExplanation ? 1 : 0)) / session.questions.length) * 100);
  return <div className="mx-auto max-w-[760px]">
    <div className="mb-6 flex items-center justify-between"><button onClick={reset} className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-indigo-600"><ChevronLeft size={16}/> 문제 만들기로</button>{!complete && <span className="text-xs font-semibold text-slate-400">{step+1} / {session.questions.length}</span>}</div>
    {complete ? <div className="rounded-2xl border border-[#eaecf2] bg-white px-6 py-12 text-center shadow-sm md:px-12"><div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><Trophy size={30}/></div><div className="text-xs font-bold uppercase tracking-widest text-indigo-500">QUIZ COMPLETE</div><h1 className="mt-2 text-3xl font-extrabold">학습 완료!</h1><p className="mt-2 text-sm text-slate-500">수고했어요. 오늘도 한 걸음 성장했네요.</p><div className="mx-auto my-8 flex max-w-sm items-center justify-center gap-10 rounded-2xl bg-[#f8f9fd] p-6"><div><div className="text-3xl font-extrabold text-indigo-600">{Math.round(session.score/session.total*100)}%</div><div className="mt-1 text-[11px] text-slate-400">정답률</div></div><div className="h-10 w-px bg-slate-200"/><div><div className="text-3xl font-extrabold">{session.score}/{session.total}</div><div className="mt-1 text-[11px] text-slate-400">정답 개수</div></div></div><div className="mb-7 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-700">{session.total-session.score===0?'완벽해요! 모든 문제를 맞혔어요.':`틀린 문제 ${session.total-session.score}개를 오답노트에 저장했어요.`}</div><button onClick={reset} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white"><RotateCcw size={16}/> 새 퀴즈 만들기</button></div> : <>
      <div className="mb-5 flex items-center justify-between"><div><div className="text-xs font-bold text-slate-800">{session.title}</div><div className="mt-1 text-[10px] text-slate-400">학습 진행률</div></div><div className="text-sm font-extrabold text-indigo-600">{progress}%</div></div><div className="mb-7 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{width:`${progress}%`}}/></div>
      <article className="rounded-2xl border border-[#eaecf2] bg-white p-5 shadow-[0_3px_14px_rgba(35,42,80,.03)] md:p-8"><div className="mb-5 flex items-center gap-2"><span className="rounded-md bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-600">문제 {step+1}</span><span className="rounded-md bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">{current.type === 'ox' ? 'OX' : '객관식'}</span></div><h2 className="mb-7 text-[18px] font-bold leading-relaxed md:text-xl">{current.question}</h2><div className="space-y-2.5">{current.choices.map((choice,index) => { const isCorrect=index===current.answer; const isSelected=index===selected; const state=showExplanation?(isCorrect?'border-emerald-300 bg-emerald-50 text-emerald-800':isSelected?'border-rose-300 bg-rose-50 text-rose-700':'border-slate-100 bg-white text-slate-500'):(isSelected?'border-indigo-400 bg-indigo-50 text-indigo-800':'border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50'); return <button key={index} disabled={showExplanation} onClick={() => setSelected(index)} className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition md:p-4 ${state}`}><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${isSelected&&!showExplanation?'bg-indigo-600 text-white':'bg-slate-100 text-slate-500'} ${showExplanation&&isCorrect?'bg-emerald-600 text-white':''}`}>{current.type==='ox'?choice:String.fromCharCode(65+index)}</span>{current.type==='ox'?'':choice}{showExplanation&&isCorrect&&<Check size={17} className="ml-auto"/>}{showExplanation&&isSelected&&!isCorrect&&<X size={17} className="ml-auto"/>}</button>; })}</div>
      {showExplanation&&<div className={`mt-5 rounded-xl p-4 ${correct?'bg-emerald-50':'bg-amber-50'}`}><div className={`mb-1 flex items-center gap-2 text-xs font-bold ${correct?'text-emerald-700':'text-amber-700'}`}><Lightbulb size={15}/>{correct?'정답이에요!':'한 번 더 복습해 봐요'}</div><p className="text-xs leading-relaxed text-slate-600">{current.explanation}</p></div>}
      <div className="mt-6 flex justify-end">{showExplanation?<button onClick={advance} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-xs font-bold text-white">{step+1===session.questions.length?'결과 보기':'다음 문제'}<ChevronRight size={15}/></button>:<button onClick={answer} disabled={selected===null} className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">정답 확인<ChevronRight size={15}/></button>}</div></article>
    </>}
  </div>;
}
