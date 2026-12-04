import type { Metadata, Viewport } from 'next';
import './globals.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

export const metadata: Metadata = {
  title: 'AI Study Mate — 영단어 학습',
  description: '내가 등록한 영단어로 객관식 테스트를 반복하는 브라우저 전용 단어 학습 앱',
  manifest: `${basePath}/manifest.webmanifest`,
  icons: { icon: `${basePath}/icons/icon-192.png`, apple: `${basePath}/icons/apple-touch-icon.png` }
};

export const viewport: Viewport = { themeColor: '#4f46e5' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
