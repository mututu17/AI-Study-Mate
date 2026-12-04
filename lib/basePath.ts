/** GitHub Pages처럼 하위 경로에 배포할 때 public/ 파일 주소 앞에 붙는 경로 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

export const asset = (path: string) => `${BASE_PATH}${path.startsWith('/') ? path : `/${path}`}`;
