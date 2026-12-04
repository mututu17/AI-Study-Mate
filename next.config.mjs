/**
 * 정적 파일만으로 동작하도록 `next build` 결과를 out/ 폴더로 내보낸다(서버 없음).
 * GitHub Pages처럼 하위 경로에 배포할 때는 NEXT_PUBLIC_BASE_PATH=/저장소이름 으로 빌드한다.
 * @type {import('next').NextConfig}
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const nextConfig = {
  reactStrictMode: true,
  output: 'export',
  trailingSlash: true,
  basePath,
  images: { unoptimized: true }
};

export default nextConfig;
