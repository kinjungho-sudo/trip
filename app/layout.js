import './globals.css';

export const metadata = {
  title: 'TripMate - 여행 준비 플래너',
  description: '친구들과 함께 여행 준비물을 관리하세요',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
