'use client';

import type { TestMode } from './nav';

export default function TestView(_props: { request: { mode: TestMode; at: number } | null }) {
  return <p className="text-sm text-slate-400">이 화면은 다음 단계에서 구현됩니다.</p>;
}
