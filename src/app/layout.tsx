import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: 'AI Routing Decision Board',
  description: 'synthetic-v1.0 · AI 라우팅 비용·품질 오프라인 시뮬레이션',
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
