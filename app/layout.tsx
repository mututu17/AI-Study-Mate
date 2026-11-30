import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'AI Study Mate', description: '내 자료로 만드는 나만의 AI 학습 메이트' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="ko"><body>{children}</body></html>; }
