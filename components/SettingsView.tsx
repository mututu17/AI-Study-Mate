'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Eye, EyeOff, HardDrive, KeyRound, Library, ListChecks, LogIn, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import { notificationsSupported, requestNotificationPermission, showNotification } from '@/lib/notify';
import { requestPersistentStorage } from '@/storage/db';
import { DEFAULT_GEMINI_MODEL, deleteSetting, setSetting, useSettings, type Direction, type Settings } from '@/storage/settings';
import { Card, Heading, Notice, SoonBadge, btn, inputBase, inputClass } from './ui';

export default function SettingsView() {
  const settings = useSettings();
  return <>
    <Heading icon={<SettingsIcon size={19} />} title="설정" subtitle="설정과 API 키는 이 브라우저에만 저장돼요." />
    {!settings ? <p className="text-sm text-slate-400">불러오는 중…</p> : <div className="space-y-4">
      <GeminiSection settings={settings} />
      <TestSection settings={settings} />
      <NotifySection settings={settings} />
      <ToeicSection />
      <AccountSection />
      <StorageSection />
    </div>}
  </>;
}

function Section({ icon, title, badge, children }: { icon: ReactNode; title: string; badge?: ReactNode; children: ReactNode }) {
  return <Card>
    <h2 className="mb-4 flex items-center gap-2 text-sm font-bold"><span className="text-indigo-600">{icon}</span>{title}{badge}</h2>
    {children}
  </Card>;
}

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; label: string }) {
  return <button role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
    className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
  </button>;
}

function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (value: T) => void; label: string }) {
  return <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
    {options.map(([option, text]) => <button key={String(option)} role="radio" aria-checked={value === option} onClick={() => onChange(option)}
      className={`rounded-lg px-3 py-2 text-xs font-semibold ${value === option ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>{text}</button>)}
  </div>;
}

const maskKey = (key: string) => key.length > 10 ? `${key.slice(0, 4)}…${key.slice(-4)}` : '••••';

function GeminiSection({ settings }: { settings: Settings }) {
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [model, setModel] = useState(settings.geminiModel);
  const [message, setMessage] = useState('');

  const saveKey = async () => {
    if (!key.trim()) return;
    await setSetting('geminiApiKey', key.trim());
    setKey('');
    setMessage('API 키를 저장했어요.');
  };
  const removeKey = async () => {
    if (!window.confirm('이 브라우저에 저장된 Gemini API 키를 삭제할까요?')) return;
    await deleteSetting('geminiApiKey');
    setMessage('API 키를 삭제했어요.');
  };
  const saveModel = async (value: string) => {
    const next = value.trim() || DEFAULT_GEMINI_MODEL;
    setModel(next);
    if (next !== settings.geminiModel) {
      await setSetting('geminiModel', next);
      setMessage(`모델을 '${next}'(으)로 바꿨어요.`);
    }
  };

  return <Section icon={<KeyRound size={16} />} title="Gemini API (예문 생성 · 일괄 입력 정리)">
    <label className="mb-1.5 block text-[11px] font-semibold text-slate-500" htmlFor="api-key">API 키 {settings.geminiApiKey && <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">저장됨 {maskKey(settings.geminiApiKey)}</span>}</label>
    <div className="flex gap-2">
      <div className="relative flex-1">
        <input id="api-key" type={show ? 'text' : 'password'} value={key} onChange={event => setKey(event.target.value)} onKeyDown={event => event.key === 'Enter' && saveKey()}
          placeholder={settings.geminiApiKey ? '새 키로 바꾸려면 입력' : 'Google AI Studio에서 발급한 키'} autoComplete="off" spellCheck={false} className={`${inputClass} pr-10`} />
        <button onClick={() => setShow(!show)} aria-label={show ? '키 숨기기' : '키 보기'} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
      </div>
      <button onClick={saveKey} disabled={!key.trim()} className={btn.primary}>저장</button>
      {settings.geminiApiKey && <button onClick={removeKey} className={btn.secondary}><Trash2 size={14} /> 키 삭제</button>}
    </div>
    <div className="mt-3 space-y-1.5">
      <Notice tone="warn">키는 이 브라우저에만 저장되며, 공용 PC에서는 사용 후 삭제하세요.</Notice>
      <p className="text-[11px] leading-relaxed text-slate-400">
        키는 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">Google AI Studio</a>에서 발급할 수 있어요.
        키가 브라우저에 저장되므로 AI Studio(또는 Google Cloud 콘솔)에서 사용 한도와 허용 도메인(HTTP 리퍼러) 제한을 걸어 두세요.
      </p>
    </div>

    <label className="mb-1.5 mt-5 block text-[11px] font-semibold text-slate-500" htmlFor="model">모델명</label>
    <div className="flex gap-2">
      <input id="model" value={model} onChange={event => setModel(event.target.value)} onBlur={event => saveModel(event.target.value)} onKeyDown={event => event.key === 'Enter' && saveModel(model)}
        spellCheck={false} className={`${inputClass} flex-1 font-mono text-[13px]`} />
      <button onClick={() => saveModel(DEFAULT_GEMINI_MODEL)} disabled={settings.geminiModel === DEFAULT_GEMINI_MODEL} className={btn.secondary}>기본값</button>
    </div>
    <p className="mt-1.5 text-[11px] text-slate-400">기본값 {DEFAULT_GEMINI_MODEL} (Google AI 문서의 Flash 계열 모델). 예: gemini-3.8-flash, gemini-3.6-flash</p>
    {message && <div className="mt-3"><Notice tone="success">{message}</Notice></div>}
  </Section>;
}

function TestSection({ settings }: { settings: Settings }) {
  const [count, setCount] = useState(String(settings.questionsPerTest));
  useEffect(() => setCount(String(settings.questionsPerTest)), [settings.questionsPerTest]);
  const commitCount = async () => {
    const value = Math.min(100, Math.max(5, Math.round(Number(count)) || settings.questionsPerTest));
    setCount(String(value));
    await setSetting('questionsPerTest', value);
  };
  const directions: [Direction, string][] = [['en2ko', '영어 → 뜻'], ['ko2en', '뜻 → 영어'], ['mixed', '섞기']];

  return <Section icon={<ListChecks size={16} />} title="테스트">
    <p className="-mt-2 mb-4 text-[11px] text-slate-400">문제 수와 보기 수는 패러프레이징 퀴즈에도 같이 적용돼요.</p>
    <div className="grid gap-5 md:grid-cols-3">
      <div>
        <label htmlFor="question-count" className="mb-2 block text-[11px] font-semibold text-slate-500">한 회차 문제 수 (5~100)</label>
        <div className="flex items-center gap-1.5">
          <input id="question-count" type="number" min={5} max={100} value={count} onChange={event => setCount(event.target.value)} onBlur={commitCount} onKeyDown={event => event.key === 'Enter' && commitCount()} className={`${inputBase} w-20 py-2`} />
          {[10, 20, 50].map(value => <button key={value} onClick={() => { setCount(String(value)); void setSetting('questionsPerTest', value); }} className={`rounded-lg px-2.5 py-2 text-xs font-semibold ${settings.questionsPerTest === value ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-500 hover:bg-slate-100'}`}>{value}</button>)}
        </div>
      </div>
      <div>
        <div className="mb-2 text-[11px] font-semibold text-slate-500">오답 보기 수 (정답 1개 + N개)</div>
        <Choice label="오답 보기 수" value={settings.choices} options={[[3, '3개'], [4, '4개'], [5, '5개']]} onChange={value => setSetting('choices', value)} />
      </div>
      <div>
        <div className="mb-2 text-[11px] font-semibold text-slate-500">출제 방향</div>
        <Choice label="출제 방향" value={settings.direction} options={directions} onChange={value => setSetting('direction', value)} />
      </div>
    </div>
  </Section>;
}

function NotifySection({ settings }: { settings: Settings }) {
  const supported = notificationsSupported();
  const [permission, setPermission] = useState<string>(supported ? Notification.permission : 'unsupported');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const toggle = async (enabled: boolean) => {
    setMessage(null);
    if (!enabled) { await setSetting('notifyEnabled', false); return; }
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      await setSetting('notifyEnabled', true);
      await showNotification('알림이 켜졌어요', '탭이 열려 있는 동안 복습할 단어가 있으면 알려 드릴게요.');
      setMessage({ tone: 'success', text: '브라우저 알림을 켰어요.' });
    } else {
      await setSetting('notifyEnabled', false);
      setMessage({ tone: 'error', text: result === 'unsupported' ? '이 브라우저는 알림을 지원하지 않아요.' : '알림 권한이 거부됐어요. 브라우저 주소창의 사이트 설정에서 알림을 허용해 주세요.' });
    }
  };

  const permissionLabel: Record<string, string> = { granted: '허용됨', denied: '차단됨', default: '아직 묻지 않음', unsupported: '지원 안 함' };

  return <Section icon={<Bell size={16} />} title="복습 알림">
    <div className="flex items-start gap-4">
      <div className="flex-1">
        <div className="text-[13px] font-semibold">브라우저 알림</div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">탭이 열려 있는 동안 약 45분마다 확인해, 다른 창을 보고 있을 때 복습할 단어가 있으면 알려 드려요. 권한 상태: {permissionLabel[permission] ?? permission}</p>
      </div>
      <Toggle label="브라우저 알림" checked={settings.notifyEnabled && permission === 'granted'} disabled={!supported} onChange={toggle} />
    </div>
    {message && <div className="mt-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
    <ul className="mt-4 space-y-1 text-[11px] leading-relaxed text-slate-400">
      <li>• 앱을 열 때 복습할 단어가 있으면 배너와 안내 창으로 알려 드려요(안내 창은 하루 한 번). 탭 제목에도 (N) 단어 복습이 표시돼요.</li>
      <li>• 탭이 닫혀 있을 때의 알림(푸시)은 서버가 필요해 지원하지 않아요.</li>
      <li>• 브라우저 메뉴의 "앱 설치"로 홈 화면에 설치하면, 지원하는 브라우저에서는 앱 아이콘 배지에 복습 수가 표시돼요.</li>
    </ul>
  </Section>;
}

function ToeicSection() {
  return <Section icon={<Library size={16} />} title="기본 토익 단어" badge={<SoonBadge />}>
    <div className="flex items-start gap-4">
      <div className="flex-1">
        <div className="text-[13px] font-semibold text-slate-500">기본 토익 단어 사용</div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">켜면 기본 토익 단어 약 1,000개가 테스트 출제 대상에 포함돼요. 끄면 출제에서만 빠지고 삭제되지는 않아요. 로그인·DB 기능과 함께 제공될 예정이에요.</p>
      </div>
      <Toggle label="기본 토익 단어 사용 (준비 중)" checked={false} disabled onChange={() => {}} />
    </div>
  </Section>;
}

function AccountSection() {
  return <Section icon={<LogIn size={16} />} title="계정 · 동기화" badge={<SoonBadge />}>
    <p className="text-[11px] leading-relaxed text-slate-400">로그인하면 여러 기기에서 단어장과 학습 기록을 동기화할 수 있게 될 예정이에요. 지금은 모든 데이터가 이 브라우저에만 저장돼요.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button disabled title="준비 중인 기능입니다" className={btn.secondary}><LogIn size={14} /> 로그인 (준비 중)</button>
      <button disabled title="준비 중인 기능입니다" className={btn.secondary}>회원가입 (준비 중)</button>
    </div>
  </Section>;
}

function StorageSection() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('');

  const refresh = async () => {
    try { setPersisted(await navigator.storage?.persisted?.() ?? null); } catch { setPersisted(null); }
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate?.usage !== undefined) setUsage(`${(estimate.usage / 1024 / 1024).toFixed(1)}MB 사용 중`);
    } catch { /* 미지원 */ }
  };
  useEffect(() => { void refresh(); }, []);

  return <Section icon={<HardDrive size={16} />} title="저장소">
    <p className="text-[12px] leading-relaxed text-slate-500">
      영구 저장: <b>{persisted === null ? '확인할 수 없음' : persisted ? '허용됨 (브라우저가 임의로 지우지 않아요)' : '허용 안 됨'}</b>{usage && ` · ${usage}`}
    </p>
    {persisted === false && <button onClick={async () => { await requestPersistentStorage(); await refresh(); }} className={`${btn.secondary} mt-3`}>영구 저장 다시 요청</button>}
    <p className="mt-2 text-[11px] leading-relaxed text-slate-400">브라우저 데이터(쿠키·사이트 데이터)를 지우면 단어와 학습 기록도 사라져요. 백업 화면에서 주기적으로 내보내 두세요.</p>
  </Section>;
}
