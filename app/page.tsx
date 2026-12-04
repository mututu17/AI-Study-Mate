'use client';

import dynamic from 'next/dynamic';

/** IndexedDB·브라우저 API만 쓰는 앱이라 서버 사전 렌더링 없이 브라우저에서만 그린다. */
const App = dynamic(() => import('@/components/App'), {
  ssr: false,
  loading: () => <div className="grid min-h-screen place-items-center text-sm text-slate-400">단어장을 불러오는 중…</div>
});

export default function Page() {
  return <App />;
}
